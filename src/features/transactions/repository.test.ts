import { checkSlip,linkSlip } from '../slips/repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveScenario } from '../planning/scenarios'
import { auditNew } from '../planning/domain'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import { makeFields, transactionSchema } from './domain'
import type { EntryDraft } from './domain'
import { loadMonth, loadTripEntries, saveMonthlyIncome, saveEntry } from './repository'
const store=vi.hoisted(()=>({docs:new Map<string,Record<string,unknown>>(),reads:0,writes:0,queryCalls:0}))
vi.mock('../../lib/firestore',()=>({ownerDb:()=>({})}))
vi.mock('firebase/firestore',async importOriginal=>{
  const actual=await importOriginal<typeof import('firebase/firestore')>()
  type Ref={path:string}
  const snapshot=(path:string)=>({id:path.split('/').at(-1),exists:()=>store.docs.has(path),data:()=>store.docs.get(path)})
  return {...actual,doc:(_db:unknown,path:string)=>({path}),collection:(_db:unknown,...path:string[])=>({path:path.join('/')}),
    where:(...args:unknown[])=>({kind:'where',args}),orderBy:()=>({kind:'order'}),documentId:()=>({}),limit:(n:number)=>({kind:'limit',n}),startAfter:(cursor:{id:string})=>({kind:'cursor',cursor}),
    query:(ref:Ref,...constraints:{kind:string;args?:unknown[];n?:number;cursor?:{id:string}}[])=>({ref,constraints}),
    getDocFromServer:async(ref:Ref)=>snapshot(ref.path),
    getDocsFromServer:async({ref,constraints}:{ref:Ref;constraints:{kind:string;args?:unknown[];n?:number;cursor?:{id:string}}[]})=>{
      store.queryCalls++
      let docs=[...store.docs.keys()].filter(path=>path.startsWith(ref.path+'/')).map(snapshot)
      for(const c of constraints.filter(c=>c.kind==='where'))docs=docs.filter(s=>s.data()?.[String(c.args?.[0])]===c.args?.[2])
      docs.sort((a,b)=>String(b.id).localeCompare(String(a.id)))
      const cursor=constraints.find(c=>c.kind==='cursor')?.cursor
      if(cursor)docs=docs.slice(docs.findIndex(d=>d.id===cursor.id)+1)
      docs=docs.slice(0,constraints.find(c=>c.kind==='limit')?.n??docs.length)
      return {docs,size:docs.length}
    },
    serverTimestamp:()=>actual.Timestamp.now(),
    runTransaction:async(_db:unknown,callback:(tx:unknown)=>Promise<unknown>)=>{
      const pending:(()=>void)[]=[]
      const result=await callback({get:async(ref:Ref)=>{store.reads++;return snapshot(ref.path)},set:(ref:Ref,value:Record<string,unknown>)=>pending.push(()=>{store.docs.set(ref.path,value);store.writes++}),update:(ref:Ref,value:Record<string,unknown>)=>pending.push(()=>{store.docs.set(ref.path,{...store.docs.get(ref.path),...value});store.writes++})})
      pending.forEach(apply=>apply());return result
    },
  }
})
const root='users/test-owner'
const today='2026-12-01'
function fields(change:Partial<EntryDraft>={}){
  const workspace=seedWorkspace('2026-12')
  workspace.methods.items.push({id:'card',name:'บัตรทดสอบ',kind:'credit',provider:'',color:'#6366f1',sortOrder:3,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}})
  return makeFields({title:'test',type:'expense',date:today,amountMinor:100,categoryId:'food',subcategoryId:null,paymentMethodId:'cash',status:'settled',treatment:'ordinary',note:'',...change},workspace,undefined,'2026-12-09')
}
beforeEach(()=>{store.docs.clear();store.reads=0;store.writes=0;store.queryCalls=0})
describe('transaction repository (mock SDK)',()=>{
  it('guards a slip across devices, even after soft delete',async()=>{
    const slipHash='a'.repeat(64)
    const change={id:'first',fields:{...fields(),slipHash,slipTime:'11:22'}}
    const original=await saveEntry('test-owner',change)
    expect(store.docs.get(root+'/slipReferences/'+slipHash)).toEqual({transactionId:'first'})
    await expect(saveEntry('test-owner',{...change,id:'another'})).rejects.toThrow('เคยบันทึก')
    await saveEntry('test-owner',{...change,original,remove:true})
    expect((await checkSlip('test-owner',slipHash,today,100)).duplicate).toBe(true)
    await expect(saveEntry('test-owner',{...change,id:'third'})).rejects.toThrow('เคยบันทึก')
    expect(store.writes).toBe(3)
  })
  it('links a matching manual row without changing its amount or import key',async()=>{
    const entry=await saveEntry('test-owner',{id:'manual',fields:{...fields(),importKey:'previous'}})
    const hash='b'.repeat(64)
    const result=await checkSlip('test-owner',hash,today,100)
    expect(result.matches.map(m=>m.id)).toEqual(['manual'])
    await linkSlip('test-owner',hash,'',entry)
    expect(store.docs.get(root+'/transactions/manual')).toMatchObject({amountMinor:100,slipHash:hash,importKey:'previous',revision:2})
    await expect(linkSlip('test-owner','c'.repeat(64),'',entry)).rejects.toThrow()
    expect(store.writes).toBe(3)
  })
  it('converts income with its current scenario revision and rejects a stale second tab',async()=>{
    const input={...auditNew(),id:'bonus',name:'bonus',kind:'income' as const,payload:{date:today,amountMinor:25000},convertedId:null}
    const first=await saveScenario('test-owner',input)
    const current=await saveScenario('test-owner',first)
    expect(current.revision).toBe(2)
    const change={id:'buy-bonus',fields:fields({type:'income',categoryId:'extra',amountMinor:25000})}
    await expect(saveEntry('test-owner',change,first)).rejects.toThrow()
    expect(store.docs.has(root+'/transactions/buy-bonus')).toBe(false)
    await saveEntry('test-owner',change,current)
    expect(store.docs.get(root+'/scenarios/bonus')).toMatchObject({convertedId:change.id,revision:3})
    await expect(saveEntry('test-owner',change,current)).rejects.toThrow()
    expect(store.writes).toBe(4)
  })
  it('creates once with stable ID and permits identical retry without another write',async()=>{
    const change={id:'one',fields:fields()}
    const entry=await saveEntry('test-owner',change)
    expect(entry.revision).toBe(1);expect(store.writes).toBe(1)
    await saveEntry('test-owner',change);expect(store.writes).toBe(1)
  })
  it('rejects missing and archived trip IDs for new assignments',async()=>{
    const tagged={...fields(),tripId:'trip-qa'}
    await expect(saveEntry('test-owner',{id:'tagged',fields:tagged})).rejects.toThrow()
    const master={...seedWorkspace().trips,items:[{id:'trip-qa',name:'QA',startDate:null,archived:false}]}
    store.docs.set(root+'/masters/trips',master)
    const original=await saveEntry('test-owner',{id:'tagged',fields:tagged})
    expect(original.tripId).toBe('trip-qa')
    store.docs.set(root+'/masters/trips',{...master,items:master.items.map(t=>({...t,archived:true}))})
    await expect(saveEntry('test-owner',{id:'new',fields:tagged})).rejects.toThrow()
    expect((await saveEntry('test-owner',{id:'tagged',original,fields:{...tagged,amountMinor:200}})).tripId).toBe('trip-qa')
  })
  it('edits with revision and moves month, rejects stale updates',async()=>{
    const original=await saveEntry('test-owner',{id:'one',fields:fields()})
    const next=await saveEntry('test-owner',{id:'one',original,fields:fields({date:'2026-11-30',amountMinor:200})})
    expect(next.month).toBe('2026-11');expect(next.revision).toBe(2)
    await expect(saveEntry('test-owner',{id:'one',original,fields:fields()})).rejects.toThrow()
    expect(store.writes).toBe(2)
  })
  it('soft deletes pending and excludes it from month query',async()=>{
    const original=await saveEntry('test-owner',{id:'one',fields:fields({status:'pending'})})
    const deleted=await saveEntry('test-owner',{id:'one',fields:original,original,remove:true})
    expect(deleted.planningRelevant).toBe(false);expect(transactionSchema.parse(deleted).deletedAt).not.toBeNull()
    expect(await loadMonth('test-owner','2026-12')).toEqual([])
  })
  it('paginates complete month and excludes other month',async()=>{
    const row=fields()
    for(let i=0;i<201;i++)store.docs.set(root+'/transactions/'+String(i).padStart(3,'0'),{...row,schemaVersion:1,revision:1,deletedAt:null,createdAt:Timestamp.now(),updatedAt:Timestamp.now()})
    store.docs.set(root+'/transactions/other',{...row,month:'2026-11'})
    expect(await loadMonth('test-owner','2026-12')).toHaveLength(201);expect(store.queryCalls).toBe(2)
  })
  it('loads a single trip across months and pages within the current workspace',async()=>{
    const row={...fields(),tripId:'trip-qa',schemaVersion:1,revision:1,deletedAt:null,createdAt:Timestamp.now(),updatedAt:Timestamp.now()}
    for(let i=0;i<200;i++)store.docs.set(root+'/transactions/'+String(i).padStart(3,'0'),row)
    store.docs.set(root+'/transactions/older',{...row,date:'2025-01-04',month:'2025-01'})
    store.docs.set(root+'/transactions/other-trip',{...row,tripId:'other'})
    store.docs.set('users/other-owner/transactions/same-trip',row)

    const results=await loadTripEntries('test-owner','trip-qa')
    expect(results).toHaveLength(201)
    expect(results).toContainEqual(expect.objectContaining({id:'older',date:'2025-01-04'}))
    expect(results.every(entry=>entry.tripId==='trip-qa')).toBe(true)
    expect(results.some(entry=>entry.id==='same-trip')).toBe(false)
    expect(store.queryCalls).toBe(2)
  })
  it('creates card-cycle guard and rejects invalid confirmed statement',async()=>{
    const change={id:'one',fields:fields({paymentMethodId:'card',treatment:'cardPurchase'})}
    const original=await saveEntry('test-owner',change)
    expect(store.docs.get(root+'/adjustments/card-guard:card:2026-12')?.revision).toBe(1)
    expect(store.writes).toBe(2)
    store.docs.set(root+'/statements/card:2026-12',{})
    await expect(saveEntry('test-owner',{...change,original,remove:true})).rejects.toThrow()
    expect(store.writes).toBe(2)
  })
  it('allows correcting purchases within confirmed statement amount without editing statement',async()=>{
    const change={id:'one',fields:fields({paymentMethodId:'card',treatment:'cardPurchase'})}
    const original=await saveEntry('test-owner',change)
    const statementPath=root+'/statements/card:2026-12'
    store.docs.set(statementPath,{purchasesMinor:200})
    const edited=await saveEntry('test-owner',{...change,original,fields:{...change.fields,amountMinor:150}})
    expect(edited.amountMinor).toBe(150)
    expect(store.docs.get(statementPath)?.purchasesMinor).toBe(200)
    await expect(saveEntry('test-owner',{...change,original:edited,fields:{...change.fields,amountMinor:201}})).rejects.toThrow()
    const removed=await saveEntry('test-owner',{...change,original:edited,fields:edited,remove:true})
    expect(removed.deletedAt).not.toBeNull()
    expect(store.docs.get(statementPath)?.purchasesMinor).toBe(200)
  })
})

describe('monthly income transaction',()=>{
 const workspace=seedWorkspace('2026-12')
 const rows=['2026-01-30','2026-02-28'].map(date=>({...fields({type:'income',categoryId:'salary',date,status:'pending'}),replacesIncome:'salary' as const}))
 beforeEach(()=>{
   for(const path of ['configs/finance','masters/categories','masters/paymentMethods'])store.docs.set(root+'/'+path,{revision:1})
 })
 it('commits together and prevents a duplicate replacement even across retries',async()=>{
   await saveMonthlyIncome('test-owner',rows,workspace)
   expect(store.writes).toBe(2)
   await expect(saveMonthlyIncome('test-owner',rows,workspace)).rejects.toThrow(/ซ้ำ|แล้ว/)
   expect(store.writes).toBe(2)
 })
 it('writes nothing when the second month already has a plan adjustment',async()=>{
   store.docs.set(root+'/adjustments/salary:2026-02',{revision:1})
   await expect(saveMonthlyIncome('test-owner',rows,workspace)).rejects.toThrow('2026-02')
   expect(store.writes).toBe(0)
 })
 it('rejects a previously entered salary with another title and value',async()=>{
   await saveEntry('test-owner',{id:'prior',fields:fields({date:'2026-02-01',type:'income',categoryId:'salary',title:'prior',status:'pending',amountMinor:50})})
   await expect(saveMonthlyIncome('test-owner',rows,workspace)).rejects.toThrow('2026-02')
   expect(store.writes).toBe(1)
 })
})

it('keeps replacement on edit, restores the plan on deletion and permits a new record',async()=>{
 const workspace=seedWorkspace('2026-12')
 for(const path of ['configs/finance','masters/categories','masters/paymentMethods'])store.docs.set(root+'/'+path,{revision:1})
 const draft=fields({date:'2026-02-28',type:'income',categoryId:'salary',status:'pending'})
 const batch=[{...draft,replacesIncome:'salary' as const}]
 await saveMonthlyIncome('test-owner',batch,workspace)
 const [original]=await loadMonth('test-owner','2026-02')
 const edited=makeFields({...draft,amountMinor:9999},workspace,original)
 expect(edited.replacesIncome).toBe('salary')
 expect(()=>makeFields({...draft,date:'2026-03-01'},workspace,original)).toThrow('เดือนเดิม')
 const saved=await saveEntry('test-owner',{id:original.id,fields:edited,original})
 await saveEntry('test-owner',{id:original.id,fields:saved,original:saved,remove:true})
 await saveMonthlyIncome('test-owner',batch,workspace)
 const active=await loadMonth('test-owner','2026-02')
 expect(active).toHaveLength(1)
 expect(active[0].id).not.toBe(original.id)
})
