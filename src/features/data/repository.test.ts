import { beforeEach,describe,it,expect,vi } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { auditNew,emptyPlanning } from '../planning/domain'
import { cashTotals,csvText } from '../transactions/domain'
import { backupFile,backupRows,canonical,parseBackup,previewImport,previewExistingChanges,serializeBackup,tripRows,workspacePaths } from './domain'
import { asOf,balances,entry,seedDocuments } from './backupFixture'
import type { Backup,SourceRow } from './domain'
import { readBackup,importRows,restoreBackup,applyExistingChanges } from './repository'
import type { Entry } from '../transactions/domain'
const store=vi.hoisted(()=>({docs:new Map<string,Record<string,unknown>>(),writes:0,attempt:0,fail:0,maxBatch:0,
 beforeAttempt:null as null|((attempt:number)=>void),beforeIndex:null as null|(()=>void),lostAck:0}))
vi.mock('../../lib/firestore',()=>({ownerDb:()=>({})}))
vi.mock('firebase/firestore',async importOriginal=>{
 const actual=await importOriginal<typeof import('firebase/firestore')>()
 type Ref={path:string}
 const snap=(path:string)=>({id:path.split('/').at(-1),exists:()=>store.docs.has(path),data:()=>store.docs.get(path)})
 return {...actual,doc:(_db:unknown,path:string)=>({path}),collection:(_db:unknown,path:string)=>({path}),
 documentId:()=>({}),orderBy:()=>({kind:'order'}),limit:(n:number)=>({kind:'limit',n}),startAfter:(cursor:{id:string})=>({kind:'cursor',cursor}),
 query:(ref:Ref,...constraints:{kind:string;n?:number;cursor?:{id:string}}[])=>({ref,constraints}),
 getDocFromServer:async(ref:Ref)=>snap(ref.path),
 getDocsFromServer:async({ref,constraints}:{ref:Ref;constraints:{kind:string;n?:number;cursor?:{id:string}}[]})=>{
   if(ref.path.endsWith('/slipReferences'))store.beforeIndex?.()
   let docs=[...store.docs.keys()].filter(p=>p.startsWith(ref.path+'/')&&!p.slice(ref.path.length+1).includes('/')).sort().map(snap)
   const cursor=constraints.find(c=>c.kind==='cursor')?.cursor
   if(cursor)docs=docs.slice(docs.findIndex(s=>s.id===cursor.id)+1)
   docs=docs.slice(0,constraints.find(c=>c.kind==='limit')?.n??docs.length)
   return {docs,size:docs.length}
 },
 serverTimestamp:()=>actual.Timestamp.now(),
 runTransaction:async(_db:unknown,callback:(tx:unknown)=>Promise<unknown>)=>{
   const writes:(()=>void)[]=[]
   store.attempt++
   store.beforeAttempt?.(store.attempt)
   const result=await callback({get:async(ref:Ref)=>{if(writes.length)throw Error('reads before writes');return snap(ref.path)},set:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{store.docs.set(ref.path,value);store.writes++}),update:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{store.docs.set(ref.path,{...store.docs.get(ref.path),...value});store.writes++})})
   if(store.fail===store.attempt)throw Error('simulated batch failure')
   store.maxBatch=Math.max(store.maxBatch,writes.length);writes.forEach(w=>w())
   if(store.lostAck===store.attempt)throw Error('simulated lost acknowledgement')
   return result
 }}
})
const ws=seedWorkspace('2026-12'),uid='test-owner',root='users/'+uid
function backup(transactions:Entry[]=[]):Backup{return {format:'my-money-backup',schemaVersion:1,exportedAt:'2026-12-10T00:00:00.000Z',workspace:ws,planning:{...emptyPlanning(),financeHistory:[],paylaterBills:[]},transactions,scenarios:[]}}
const path=(p:string)=>root+(p?'/'+p:'')
beforeEach(()=>{
 store.docs.clear()
 Object.assign(store,{writes:0,attempt:0,fail:0,maxBatch:0,beforeAttempt:null,beforeIndex:null,lostAck:0})
 for(const r of backupRows(backup()))store.docs.set(path(r.path),r.value)
})

// Populate the mock independently of backupRows so omissions in the writer are observable.
function seedSource(){
 seedDocuments((key,value)=>store.docs.set('users/source'+(key?'/'+key:''),{...value}))
}
describe('interrupted writes and competing devices (mock SDK only)',()=>{
 function putEntry(e:Entry){
  const {id,...value}=e
  store.docs.set(path('transactions/'+id),value)
 }
 it('updates only selected amounts by ID, preserving salary replacement and creation audit',async()=>{
  const salary:Entry={...entry(1),type:'income',categoryId:'salary',replacesIncome:'salary',planningRelevant:true}
  const expense=entry(2)
  putEntry(salary);putEntry(expense)
  const reviewed=await readBackup(uid)
  const csv=tripRows(csvText([{...salary,amountMinor:3443140},{...expense,amountMinor:900}],ws))
  const [first]=previewExistingChanges(csv,ws,reviewed.transactions,'update')
  expect(await applyExistingChanges(uid,'update',[first],()=>{},reviewed)).toBe(1)
  const result=await readBackup(uid)
  const updated=result.transactions.find(e=>e.id===salary.id)!
  expect(updated).toEqual({...salary,amountMinor:3443140,revision:salary.revision+1,updatedAt:updated.updatedAt})
  expect(result.transactions.find(e=>e.id===expense.id)).toEqual(expense)
  expect(previewExistingChanges(csv,ws,result.transactions,'update')[0].alreadyPresent).toBe(true)
  await expect(applyExistingChanges(uid,'update',[first],()=>{},reviewed)).rejects.toThrow('ตรวจรายการ')
  expect(store.writes).toBe(1)
 })
 it('rejects a competing edit before updating any row in the same batch',async()=>{
  const original=[entry(1),entry(2)]
  original.forEach(putEntry)
  const reviewed=await readBackup(uid)
  const csv=tripRows(csvText(original.map(e=>({...e,amountMinor:500})),ws))
  const rows=previewExistingChanges(csv,ws,reviewed.transactions,'update')
  store.beforeAttempt=()=>putEntry({...original[1],note:'changed on another device',revision:2})
  await expect(applyExistingChanges(uid,'update',rows,()=>{},reviewed)).rejects.toThrow('ยอดเดิมและยอดใหม่')
  expect(store.writes).toBe(0)
  expect((await readBackup(uid)).transactions[0]).toEqual(original[0])
 })
 it('soft-deletes only selected rows, retains slip references and skips deleted IDs on retry',async()=>{
  const receipt={...entry(1),slipHash:'f'.repeat(64),slipTime:'12:30'}
  const salary:Entry={...entry(2),type:'income',categoryId:'salary',replacesIncome:'salary',planningRelevant:true}
  const unselected=entry(3)
  const original=[receipt,salary,unselected]
  original.forEach(putEntry)
  const guard={transactionId:receipt.id}
  store.docs.set(path('slipReferences/'+receipt.slipHash),guard)
  const reviewed=await readBackup(uid)
  const csv=tripRows(csvText(original,ws))
  const rows=previewExistingChanges(csv,ws,reviewed.transactions,'delete')
  expect(rows[1].warning).toContain('ยอดรายรับตามแผน')
  await expect(applyExistingChanges(uid,'delete',[{...rows[0],operation:'update'}],()=>{},reviewed)).rejects.toThrow('รายการที่จะลบ')
  expect(await applyExistingChanges(uid,'delete',rows.slice(0,2),()=>{},reviewed)).toBe(2)
  const after=await readBackup(uid)
  for(const [index,before] of original.slice(0,2).entries()){
   const current=after.transactions[index]
   expect(current.deletedAt).not.toBeNull()
   expect(current).toEqual({...before,deletedAt:current.deletedAt,updatedAt:current.updatedAt,revision:before.revision+1,planningRelevant:false})
  }
  expect(after.transactions[2]).toEqual(unselected)
  expect(store.docs.get(path('slipReferences/'+receipt.slipHash))).toEqual(guard)
  expect(previewExistingChanges(csv,ws,after.transactions,'delete').map(row=>!!row.fields)).toEqual([false,false,true])
 })
 it('rechecks a slip committed between queries and rejects the stale CSV preview',async()=>{
  const reviewed=await readBackup(uid)
  const slip={...entry(1),slipHash:'c'.repeat(64)}
  const rows=await previewImport(tripRows(csvText([slip],ws)),{},ws,[],asOf)
  store.beforeIndex=()=>{
   store.beforeIndex=null
   putEntry(slip)
   store.docs.set(path('slipReferences/'+slip.slipHash),{transactionId:slip.id})
  }
  await expect(importRows(uid,rows,ws,()=>{},reviewed)).rejects.toThrow('ตัวอย่าง')
  expect(store.writes).toBe(0)
 })
 it('never restores an extra document removed after the user reviewed the file',async()=>{
  const first=entry(1)
  putEntry(first)
  const reviewed=await readBackup(uid)
  store.docs.delete(path('transactions/'+first.id))
  await expect(restoreBackup(uid,backup([first,entry(2)]),()=>{},reviewed)).rejects.toThrow('ตัวอย่าง')
  expect(store.writes).toBe(0)
 })
 it('does not silently shrink a confirmed CSV selection after a competing import',async()=>{
  const first=entry(1),reviewed=await readBackup(uid)
  const rows=await previewImport(tripRows(csvText([first,entry(2)],ws)),{},ws,[],asOf)
  putEntry(first)
  await expect(importRows(uid,rows,ws,()=>{},reviewed)).rejects.toThrow('ตัวอย่าง')
  expect(store.writes).toBe(0)
 })
 it('stops before the next restore batch if another device edits the workspace',async()=>{
  const source=backup(Array.from({length:101},(_,i)=>entry(i)))
  store.beforeAttempt=n=>{
   if(n===2)store.docs.set(path(workspacePaths.methods),{...ws.methods,revision:2})
  }
  await expect(restoreBackup(uid,source,()=>{})).rejects.toThrow('การตั้งค่า')
  expect(store.writes).toBe(100)
  expect(store.docs.has(path('transactions/'+source.transactions[100].id))).toBe(false)
 })
 it.each(['CSV','JSON'])('stops %s when a competing device takes a slip after the preflight',async mode=>{
  const slip={...entry(1),slipHash:'a'.repeat(64)}
  const other={...slip,id:'competing'}
  const key=path('slipReferences/'+slip.slipHash)
  store.beforeAttempt=()=>{putEntry(other);store.docs.set(key,{transactionId:other.id})}
  const rows=await previewImport(tripRows(csvText([entry(2),slip],ws)),{},ws,[],asOf)
  await expect(mode==='CSV'?importRows(uid,rows,ws,()=>{}):restoreBackup(uid,backup([entry(2),slip]),()=>{})).rejects.toThrow('เคยบันทึก')
  expect(store.writes).toBe(0)
  expect(store.docs.get(key)).toEqual({transactionId:other.id})
 })
 it.each(['CSV','JSON'])('rejects the entire second %s batch when a different amount takes its last ID',async mode=>{
  const entries=Array.from({length:102},(_,i)=>entry(i))
  const competing={...entries[101],amountMinor:98765}
  const reviewed=await readBackup(uid)
  const rows=await previewImport(tripRows(csvText(entries,ws)),{},ws,[],asOf)
  store.beforeAttempt=n=>{if(n===2)putEntry(competing)}
  const progress=vi.fn()
  const run=mode==='CSV'?importRows(uid,rows,ws,progress,reviewed):restoreBackup(uid,backup(entries),progress,reviewed)
  await expect(run).rejects.toThrow(/ระหว่าง/)
  expect(progress.mock.calls).toEqual([[100,102]])
  expect(store.writes).toBe(100)
  expect(store.docs.has(path('transactions/'+entries[100].id))).toBe(false)
  expect(store.docs.get(path('transactions/'+competing.id))?.amountMinor).toBe(98765)
  const current=await readBackup(uid)
  if(mode==='CSV'){
   const fresh=await previewImport(tripRows(csvText(entries,ws)),{},ws,current.transactions,asOf)
   expect(fresh.filter(r=>r.fields).map(r=>r.id)).toEqual([entries[100].id])
   expect(fresh.at(-1)?.issue).toContain('ไม่เขียนทับ')
  }else{
   await expect(restoreBackup(uid,backup(entries),progress,current)).rejects.toThrow('ไม่เขียนทับ')
  }
  expect(store.writes).toBe(100)
 })
 it.each(['CSV','JSON'])('resumes %s after a committed batch loses its acknowledgement',async mode=>{
  const entries=Array.from({length:201},(_,i)=>({...entry(i),slipHash:i.toString(16).padStart(64,'0')}))
  const source=parseBackup(serializeBackup(backup(entries)))
  const csv=csvText(entries,ws)
  async function run(){
   const reviewed=await readBackup(uid)
   if(mode==='JSON')return restoreBackup(uid,source,()=>{},reviewed)
   const rows=await previewImport(tripRows(csv),{},ws,reviewed.transactions,asOf)
   return importRows(uid,rows,ws,()=>{},reviewed)
  }
  store.lostAck=2
  await expect(run()).rejects.toThrow('lost acknowledgement')
  expect((await readBackup(uid)).transactions).toHaveLength(200)
  expect(await run()).toBe(1)
  expect(await run()).toBe(0)
  expect(store.writes).toBe(402)
  const restored=await readBackup(uid)
  expect(csvText(restored.transactions,ws)).toBe(csv)
  expect(cashTotals(restored.transactions,asOf)).toEqual(cashTotals(entries,asOf))
 })
})
describe('data repository (mock SDK only)',()=>{
 it('imports an exported CSV without mapping, keeps slip guards and does not duplicate cash on retry',async()=>{
  const source=seedWorkspace('2026-12')
  source.trips.items.push({id:'beach',name:'เที่ยว,ทะเล',startDate:'2026-12-01',archived:false})
  const entries:Entry[]=[
   {...entry(1),title:'=ชา, "เย็น"',note:"'=ก่อน\nหลัง",paymentMethodId:'bank',tripId:'beach',slipHash:'a'.repeat(64),slipTime:'09:45'},
   {...entry(2),type:'income',categoryId:'extra',amountMinor:25123,paymentMethodId:'cash'},
   {...entry(3),status:'pending',planningRelevant:true},
   {...entry(4),type:'income',categoryId:'salary',status:'pending',planningRelevant:true},
   {...entry(5),deletedAt:auditNew().createdAt},
  ]
  const rows=tripRows(csvText(entries,source))
  expect(rows).toHaveLength(4)
  const preview=await previewImport(rows,{},ws,[],asOf)
  expect(preview.map(r=>r.issue)).toEqual([undefined,undefined,undefined,undefined])
  expect(await importRows(uid,preview,ws,()=>{})).toBe(4)
  const restored=await readBackup(uid)
  expect(cashTotals(restored.transactions,asOf)).toEqual(cashTotals(entries,asOf))
  expect(csvText(restored.transactions,restored.workspace)).toBe(csvText(entries,source))
  expect(store.docs.get(path('slipReferences/'+'a'.repeat(64)))).toEqual({transactionId:entries[0].id})
  expect(restored.workspace.trips.items).toEqual(source.trips.items)
  const writes=store.writes
  expect(await importRows(uid,preview,restored.workspace,()=>{})).toBe(0)
  expect(store.writes).toBe(writes)
 })
 it('previews linked records only as references and never converts them to cash',async()=>{
  seedSource()
  const original=await readBackup('source')
  const rows=tripRows(csvText(original.transactions,original.workspace))
  const preview=await previewImport(rows,{},original.workspace,[],asOf)
  for(const id of ['phone-origin','loan-origin','rent','later','payment','income','card']){
   const row=preview.find(r=>r.id===id)
   expect(row?.fields).toBeUndefined()
   expect(row?.issue).toContain('JSON')
  }
 })
 it('round-trips every collection via a JSON file with identical financial results',async()=>{
  seedSource()
  const original=await readBackup('source')
  const file=backupFile(original)
  const source=parseBackup(await file.text())
  expect(source.configAudit).toEqual(original.configAudit)
  const before=balances(original)
  expect(before.cash).toEqual({actualEarned:900000,cashIn:912000,cashOut:6825,cardPurchases:2000,installmentPurchases:12000,pendingExpense:321,pendingIncome:654})
  expect(before.dashboard.cashBase).toBe(955175)
  expect(before.trip.consumption).toBe(12125)
  expect(before.events.get('pl:2026-12')?.cashRemaining).toBe(0)
  expect(before.events.get('cc:2026-12')?.cashRemaining).toBe(0)
  expect(before.events.get('phone:1')?.cashRemaining).toBe(0)
  expect(before.events.get('cc:2027-01')?.cashRemaining).toBe(1100)
  expect(store.writes).toBe(0)
  await restoreBackup(uid,source,()=>{})
  const restored=await readBackup(uid)
  expect(canonical(backupRows(restored))).toBe(canonical(backupRows(original)))
  expect(balances(restored)).toEqual(before)
  const writes=store.writes
  expect(await restoreBackup(uid,source,()=>{})).toBe(0)
  expect(store.writes).toBe(writes)
  const snapshot=(prefix:string)=>new Map([...store.docs].filter(([k])=>k===prefix||k.startsWith(prefix+'/')).map(([k,v])=>[k.slice(prefix.length),v]))
  expect(snapshot(root)).toEqual(snapshot('users/source'))
 })
 it('rejects an oversized UTF-8 backup before offering an unrestorable download',()=>{
  const source=backup()
  const note='ก'.repeat(1000)
  const template=entry(1)
  source.transactions=Array.from({length:7200},(_,i)=>({...template,id:'row-'+i,note}))
  expect(()=>backupFile(source)).toThrow('20 MB')
 })
 it('rejects a second purchase claiming the same installment plan before writes',async()=>{
  seedSource()
  const source=await readBackup('source')
  const purchase=source.transactions.find(e=>e.id==='phone-origin')!
  source.transactions.push({...purchase,id:'duplicate'})
  await expect(restoreBackup(uid,source,()=>{})).rejects.toThrow('ต้นทาง')
  expect(store.writes).toBe(0)
 })
 it('can resume when a batch boundary would separate plans from their origins',async()=>{
  seedSource()
  const source=parseBackup(serializeBackup(await readBackup('source')))
  source.transactions.unshift(...Array.from({length:110},(_,i)=>entry(i)))
  store.fail=3
  await expect(restoreBackup(uid,source,()=>{})).rejects.toThrow('simulated batch failure')
  await readBackup(uid)
  await restoreBackup(uid,source,()=>{})
  expect(await restoreBackup(uid,source,()=>{})).toBe(0)
 })
 it('rejects an inconsistent monthly path or an orphan reservation before writing',async()=>{
  store.docs.set(path('monthlyConfigs/2026-11'),ws.finance)
  await expect(readBackup(uid)).rejects.toThrow('ประวัติงบ')
  store.docs.delete(path('monthlyConfigs/2026-11'))
  store.docs.set(path('slipReferences/'+'a'.repeat(64)),{transactionId:'orphan'})
  await expect(restoreBackup(uid,backup([entry(1)]),()=>{})).rejects.toThrow('สลิปซ้ำ')
  expect(store.writes).toBe(0)
 })
 it('checks the final persisted data rather than reporting success after a concurrent change',async()=>{
  const source=backup([entry(1)])
  await expect(restoreBackup(uid,source,()=>{
   const key=path('transactions/'+source.transactions[0].id)
   store.docs.set(key,{...store.docs.get(key),amountMinor:555})
  })).rejects.toThrow('ไม่เขียนทับ')
  expect(store.writes).toBe(1)
 })
 it('rebuilds reservations from backup, including deleted rows, and rejects repeated hashes',async()=>{
  const a={...entry(1),slipHash:'a'.repeat(64)},b={...entry(2),slipHash:'b'.repeat(64)}
  await expect(restoreBackup(uid,backup([a,{...b,slipHash:a.slipHash}]),()=>{})).rejects.toThrow('สลิปซ้ำ')
  expect(store.writes).toBe(0)
  const source=backup([a,{...b,deletedAt:b.createdAt}])
  await restoreBackup(uid,source,()=>{})
  expect(store.docs.get(path('slipReferences/'+a.slipHash))).toEqual({transactionId:a.id})
  expect(store.docs.get(path('slipReferences/'+b.slipHash))).toEqual({transactionId:b.id})
  expect(await restoreBackup(uid,source,()=>{})).toBe(0)
 })
 it('exports all pages including deleted and does not write',async()=>{
  for(let i=0;i<201;i++){const e=entry(i);const {id,...raw}=e;store.docs.set(path('transactions/'+id),{...raw,...(i===0?{deletedAt:e.updatedAt}: {})})}
  const b=await readBackup(uid);expect(b.transactions).toHaveLength(201);expect(b.transactions.filter(e=>e.deletedAt)).toHaveLength(1);expect(store.writes).toBe(0)
 })
 it('restores missing data in bounded batches and retries without duplicates',async()=>{
  const b=backup(Array.from({length:201},(_,i)=>entry(i)));store.fail=2
  await expect(restoreBackup(uid,b,()=>{})).rejects.toThrow()
  expect(store.writes).toBe(100);store.fail=0
  expect(await restoreBackup(uid,b,()=>{})).toBe(101);expect(await restoreBackup(uid,b,()=>{})).toBe(0)
  expect((await readBackup(uid)).transactions).toHaveLength(201);expect(store.maxBatch).toBe(100)
 })
 it('prevents overwriting conflicts before writes',async()=>{
  const e=entry(1),{id,...raw}=e;store.docs.set(path('transactions/'+id),raw)
  await expect(restoreBackup(uid,backup([{...e,amountMinor:555}]),()=>{})).rejects.toThrow()
  expect(store.writes).toBe(0)
 })
 it('imports once and safely retries the same file after partial failure',async()=>{
  const rows:SourceRow[]=Array.from({length:101},(_,i)=>({row:i+9,sourceId:'qa'+i,date:'2026-12-01',title:'QA_TEST '+i,category:'อาหาร',status:'จ่ายแล้ว',amount:'1.00',note:''}))
  const preview=await previewImport(rows,{'อาหาร':'food'},ws,[],'2026-12-10')
  store.fail=2;await expect(importRows(uid,preview,ws,()=>{})).rejects.toThrow();expect(store.writes).toBe(100)
  store.fail=0;expect(await importRows(uid,preview,ws,()=>{})).toBe(1);expect(await importRows(uid,preview,ws,()=>{})).toBe(0);expect(store.writes).toBe(101)
 })
 it('creates trip masters atomically and resumes after interrupted import',async()=>{
  const input:SourceRow[]=Array.from({length:101},(_,i)=>({row:i+9,sourceId:'trip-row-'+i,date:'2026-12-01',title:'QA trip '+i,category:'อาหาร',status:'จ่ายแล้ว',amount:'1',note:'',tripId:i<100?'trip-one':'trip-two',tripName:'QA trip',tripStartDate:i<100?'2026-12-01':'2026-12-02'}))
  const rows=await previewImport(input,{'อาหาร':'food'},ws,[],'2026-12-10')
  store.fail=2
  await expect(importRows(uid,rows,ws,()=>{})).rejects.toThrow()
  const first=await readBackup(uid)
  expect(first.transactions).toHaveLength(100);expect(first.workspace.trips.items.map(t=>t.id)).toEqual(['trip-one'])
  store.fail=0
  expect(await importRows(uid,rows,first.workspace,()=>{})).toBe(1)
  const final=await readBackup(uid)
  expect(final.workspace.trips.items.map(t=>t.id)).toEqual(['trip-one','trip-two'])
  expect(final.transactions.filter(e=>e.tripId==='trip-two')).toHaveLength(1)
  expect(await importRows(uid,rows,final.workspace,()=>{})).toBe(0)
 })
 it('rejects import if workspace revision changed',async()=>{
  const rows=await previewImport([{row:9,sourceId:'qa',date:'2026-12-01',title:'QA_TEST',category:'อาหาร',status:'จ่ายแล้ว',amount:'1',note:''}],{'อาหาร':'food'},ws,[],'2026-12-10')
  store.docs.set(path(workspacePaths.categories),{...ws.categories,revision:2})
  await expect(importRows(uid,rows,ws,()=>{})).rejects.toThrow();expect(store.writes).toBe(0)
 })
})
