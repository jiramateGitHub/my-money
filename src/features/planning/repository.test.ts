import { beforeEach,describe,it,expect,vi } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { auditNew,emptyPlanning } from './domain'
import type { Plan,PlanningData } from './domain'
import { commitPlanning } from './repository'
const db=vi.hoisted(()=>({docs:new Map<string,Record<string,unknown>>(),writes:0}))
vi.mock('../../lib/firestore',()=>({ownerDb:()=>({})}))
vi.mock('firebase/firestore',async importOriginal=>{
 const actual=await importOriginal<typeof import('firebase/firestore')>()
 type Ref={path:string}
 return {...actual,doc:(_db:unknown,path:string)=>({path}),serverTimestamp:()=>actual.Timestamp.now(),
 runTransaction:async(_db:unknown,callback:(tx:unknown)=>Promise<unknown>)=>{
  const writes:(()=>void)[]=[]
  const result=await callback({get:async(ref:Ref)=>{if(writes.length)throw Error('reads must precede writes');return {exists:()=>db.docs.has(ref.path),data:()=>db.docs.get(ref.path)}},set:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{db.docs.set(ref.path,value);db.writes++}),update:(ref:Ref,value:Record<string,unknown>)=>writes.push(()=>{db.docs.set(ref.path,{...db.docs.get(ref.path),...value});db.writes++}),delete:(ref:Ref)=>writes.push(()=>{db.docs.delete(ref.path);db.writes++})})
  writes.forEach(w=>w());return result
 } }
})
const root='users/test-owner'
const ws=seedWorkspace('2026-12')
const plan:Plan={...auditNew(),id:'bill',kind:'once',name:'QA',categoryId:'home',subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{dueDate:'2026-12-10',amountMinor:1000,estimated:false}}
const data:PlanningData={...emptyPlanning(),plans:[plan]}
beforeEach(()=>{db.docs.clear();db.writes=0;db.docs.set(root+'/configs/finance',ws.finance);db.docs.set(root+'/masters/categories',ws.categories);db.docs.set(root+'/masters/paymentMethods',ws.methods);db.docs.set(root+'/plans/bill',plan)})
describe('planning commit revision guards (mock SDK)',()=>{
 it('writes actual and plan revision in one transaction',async()=>{
  const r=await commitPlanning('test-owner',data,ws,{kind:'payment',eventId:'bill',id:'payment',date:'2026-12-09',amount:400,methodId:'cash'})
  expect(db.writes).toBe(2);expect(db.docs.get(root+'/plans/bill')?.revision).toBe(2);expect(r.entries[0].entry.occurrenceId).toBe('bill')
 })
 it('rejects concurrent plan change with no writes',async()=>{
  db.docs.set(root+'/plans/bill',{...plan,revision:2})
  await expect(commitPlanning('test-owner',data,ws,{kind:'payment',eventId:'bill',id:'payment',date:'2026-12-09',amount:400,methodId:'cash'})).rejects.toThrow()
  expect(db.writes).toBe(0)
 })
 it('rejects changed master/config revision before any write',async()=>{
  db.docs.set(root+'/configs/finance',{...ws.finance,revision:2})
  await expect(commitPlanning('test-owner',data,ws,{kind:'payment',eventId:'bill',id:'payment',date:'2026-12-09',amount:400,methodId:'cash'})).rejects.toThrow()
  expect(db.writes).toBe(0)
 })
})
