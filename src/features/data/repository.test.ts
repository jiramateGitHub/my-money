import { beforeEach,describe,it,expect,vi } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { auditNew,emptyPlanning } from '../planning/domain'
import { makeFields } from '../transactions/domain'
import { backupRows,previewImport,workspacePaths } from './domain'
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
describe('data repository (mock SDK only)',()=>{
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
