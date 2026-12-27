import { beforeEach,describe,it,expect,vi } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { auditNew,buildOccurrences,emptyPlanning,forecastPreview,makeSchedule } from '../planning/domain'
import { cashTotals,csvText,makeFields } from '../transactions/domain'
import { backupFile,backupRows,canonical,parseBackup,previewImport,serializeBackup,tripRows,workspacePaths } from './domain'
import { dashboardMetrics } from '../overview/metrics'
import { reportModel } from '../overview/report'
import { tripSummary } from '../overview/tripInsights'
import { calendarMonth } from '../transactions/calendar'
import type { Backup,SourceRow } from './domain'
import { readBackup,importRows,restoreBackup } from './repository'
import type { Entry } from '../transactions/domain'
const store=vi.hoisted(()=>({docs:new Map<string,Record<string,unknown>>(),writes:0,attempt:0,fail:0,maxBatch:0}))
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
   const result=await callback({get:async(ref:Ref)=>{if(writes.length)throw Error('reads before writes');return snap(ref.path)},set:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{store.docs.set(ref.path,value);store.writes++}),update:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{store.docs.set(ref.path,{...store.docs.get(ref.path),...value});store.writes++})})
   if(store.fail===store.attempt)throw Error('simulated batch failure')
   store.maxBatch=Math.max(store.maxBatch,writes.length);writes.forEach(w=>w());return result
 }}
})
const ws=seedWorkspace('2026-12'),uid='test-owner',root='users/'+uid
function backup(transactions:Entry[]=[]):Backup{return {format:'my-money-backup',schemaVersion:1,exportedAt:'2026-12-10T00:00:00.000Z',workspace:ws,planning:{...emptyPlanning(),financeHistory:[],paylaterBills:[]},transactions,scenarios:[]}}
const path=(p:string)=>root+(p?'/'+p:'')
function entry(i:number):Entry{return {...auditNew(),...makeFields({type:'expense',title:'QA_TEST '+i,date:'2026-12-01',amountMinor:100+i,categoryId:'food',subcategoryId:null,paymentMethodId:null,status:'settled',treatment:'ordinary',note:''},ws,undefined,'2026-12-10'),id:'qa-'+String(i).padStart(4,'0'),deletedAt:null}}
beforeEach(()=>{store.docs.clear();store.writes=0;store.attempt=0;store.fail=0;store.maxBatch=0;for(const r of backupRows(backup()))store.docs.set(path(r.path),r.value)})

// Populate the mock independently of backupRows so omissions in the writer are observable.
const asOf='2026-12-10'
function seedSource(){
 const put=(key:string,value:object)=>store.docs.set('users/source'+(key?'/'+key:''),{...value})
 const audit=auditNew(),date='2026-12-01'
 const times={createdAt:audit.createdAt,updatedAt:audit.updatedAt}
 put('',{...ws.profile,...times,displayName:'QA'})
 put('configs/preferences',{...ws.preferences,forecastMonths:6})
 put('configs/finance',{...ws.finance,openingCashMinor:50000,salaryMinor:900000,livingMinor:30000,categoryBudgets:{food:10000},additions:[{id:'gift',name:'Gift',date,amountMinor:111,categoryId:'extra'}]})
 put('monthlyConfigs/2026-11',{...ws.finance,...times,effectiveMonth:'2026-11',month:'2026-11',salaryMinor:800000})
 put('masters/trips',{...ws.trips,items:[{id:'trip',name:'Trip',startDate:date,archived:true}]})
 put('masters/categories',{...ws.categories,items:ws.categories.items.map(c=>c.id==='food'?{...c,children:[{id:'tea',name:'Tea',archived:false,sortOrder:0}]}:c)})
 const method={provider:'QA',color:'#123456',archived:false,sortOrder:3}
 put('masters/paymentMethods',{...ws.methods,items:[...ws.methods.items,
  {...method,id:'cc',name:'Card',kind:'credit',card:{limitMinor:1000000,cutDay:3,payDay:15}},
  {...method,id:'pl',name:'Later',kind:'paylater',paylater:{dueDay:12}}]})
 const plan={...audit,name:'QA',categoryId:'shopping',subcategoryId:null,provider:'QA',methodId:null,note:'',status:'active',inactiveFrom:null}
 put('plans/rent',{...plan,kind:'recurring',terms:{startDate:date,endDate:null,intervalMonths:1,amountMinor:1000,estimated:false}})
 put('plans/once',{...plan,kind:'once',terms:{dueDate:date,amountMinor:500,estimated:true}})
 put('adjustments/once',{...audit,occurrenceId:'once',ownerId:'once',originalDueDate:date,originalAmountMinor:500,amountMinor:600,rescheduledDate:'2026-12-13',cancelled:false,finalized:true})
 for(const id of ['phone','loan']){
  const terms=makeSchedule({mode:'zero',amount:12000,principal:null,down:0,count:3,first:date,rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:id==='phone'?'installment':'cashAdvance'},asOf)
  put('plans/'+id,{...plan,methodId:'cc',kind:'installment',terms:{...terms,originTransactionId:id+'-origin'}})
 }
 const bill={...audit,cardId:'cc',billingMonth:'2026-12',dueDate:'2026-12-15',purchasesMinor:2000,feesMinor:100,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:null,covered:[{occurrenceId:'phone:1',amountMinor:4000}],note:''}
 put('statements/cc:2026-12',bill)
 put('statements/cc:2027-01',{...bill,billingMonth:'2027-01',dueDate:'2027-01-15',purchasesMinor:0,feesMinor:0,covered:[],openingBalanceMinor:1100,carriedFrom:[{statementId:'cc:2026-12',amountMinor:1100}]})
 put('paylaterBills/pl:2026-12',{...audit,methodId:'pl',billingMonth:'2026-12',dueDate:'2026-12-12',amountMinor:700,note:''})
 put('scenarios/bonus',{...audit,kind:'income',name:'Bonus',payload:{date,categoryId:'extra',amountMinor:300},convertedId:null})
 for(const kind of ['installment','cashAdvance']){
  put('scenarios/'+kind,{...audit,kind,name:kind,payload:{amount:12000,first:date,mode:'zero',count:3,methodId:'cc',categoryId:'shopping'},convertedId:kind==='installment'?'phone':null})
 }
 for(const kind of ['recurring','once']){
  put('scenarios/'+kind,{...audit,kind,name:kind,payload:{date,amountMinor:500,categoryId:'shopping'},convertedId:null})
 }
 put('scenarios/later',{...audit,kind:'paylater',name:'QA',payload:{methodId:'pl',amountMinor:700,billingMonth:'2026-12',dueDate:'2026-12-12'},convertedId:null})
 put('scenarios/settle',{...audit,kind:'settlement',name:'QA',payload:{date,planId:'loan',payoffMinor:11000,feeMinor:100},convertedId:null})
 const {id:unused,...base}=entry(1);void unused
 const add=(id:string,amountMinor:number,fields:Partial<Entry>)=>{
  put('transactions/'+id,{...base,title:id,amountMinor,planningRelevant:true,...fields})
  if(fields.slipHash)put('slipReferences/'+fields.slipHash,{transactionId:id})
 }
 add('income',900000,{type:'income',categoryId:'salary',replacesIncome:'salary'})
 add('loan-origin',12000,{type:'income',categoryId:'extra',treatment:'loanProceeds',originPlanId:'loan'})
 add('phone-origin',12000,{treatment:'installmentPurchase',originPlanId:'phone',paymentMethodId:'cc',tripId:'trip'})
 add('card',2000,{treatment:'cardPurchase',paymentMethodId:'cc',cardId:'cc',billingMonth:'2026-12',cardDue:bill.dueDate})
 add('payment',5000,{categoryId:'credit',statementId:'cc:2026-12',occurrenceId:'cc:2026-12',slipHash:'a'.repeat(64),slipTime:'12:34'})
 add('later',700,{occurrenceId:'pl:2026-12'})
 add('rent',1000,{occurrenceId:'rent:'+date,planId:'rent'})
 add('tea',125,{tripId:'trip',subcategoryId:'tea',planningRelevant:false,importKey:'trip-v1:tea',paymentMethodId:'cash'})
 add('pending',321,{status:'pending'})
 add('pending-income',654,{status:'pending',type:'income',categoryId:'extra'})
 add('removed',999999,{deletedAt:audit.updatedAt,slipHash:'b'.repeat(64),planningRelevant:false})
}
function balances({transactions,planning,workspace}:Backup){
 const events=buildOccurrences(planning,workspace,asOf)
 const finance=workspace.finance
 return {
  cash:cashTotals(transactions,asOf),
  dashboard:dashboardMetrics({today:asOf,finance,entries:transactions,openingEntries:transactions,events,planning,openingLoaded:true}),
  forecast:forecastPreview(events,transactions,finance,asOf,12,planning.financeHistory),
  report:reportModel(transactions,planning,events,'2026-12-01','2026-12-31',asOf),
  calendar:calendarMonth(transactions,'2026-12',asOf),
  trip:tripSummary(transactions,'trip',asOf),
  events,
 }
}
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
