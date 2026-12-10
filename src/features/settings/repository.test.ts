import { beforeEach, describe, expect, it, vi } from 'vitest'
import { seedWorkspace } from './schema'
import { loadWorkspace, saveWorkspace } from './repository'
import type { Workspace } from './schema'

const store = vi.hoisted(() => ({docs:new Map<string,Record<string,unknown>>(),reads:0,writes:0}))
vi.mock('../../lib/firestore',()=>({ownerDb:()=>({})}))
vi.mock('firebase/firestore',()=>{
  type Ref={path:string}
  const read=(ref:Ref)=>{
    store.reads++
    return {exists:()=>store.docs.has(ref.path),data:()=>structuredClone(store.docs.get(ref.path))}
  }
  return {
    doc:(_db:unknown,path:string)=>({path}),
    getDocFromServer:async(ref:Ref)=>read(ref),
    serverTimestamp:()=>null,
    runTransaction:async(_db:unknown,callback:(tx:unknown)=>Promise<unknown>)=>{
      const pending:(()=>void)[]=[]
      const result=await callback({
        get:async(ref:Ref)=>read(ref),
        set:(ref:Ref,value:Record<string,unknown>)=>pending.push(()=>{store.docs.set(ref.path,structuredClone(value));store.writes++}),
        update:(ref:Ref,value:Record<string,unknown>)=>pending.push(()=>{store.docs.set(ref.path,{...store.docs.get(ref.path),...structuredClone(value)});store.writes++}),
      })
      pending.forEach(apply=>apply())
      return result
    },
  }
})
const root='users/test-owner'
const paths:Record<keyof Workspace,string>={profile:'',categories:'/masters/categories',methods:'/masters/paymentMethods',trips:'/masters/trips',preferences:'/configs/preferences',finance:'/configs/finance'}
function put(data:Workspace){
  for(const key of Object.keys(paths) as (keyof Workspace)[])store.docs.set(root+paths[key],structuredClone(data[key]))
}
beforeEach(()=>{store.docs.clear();store.reads=0;store.writes=0})
describe('workspace repository with mocked Firestore',()=>{
  it('reads six documents and writes nothing on normal load',async()=>{
    const seed=seedWorkspace('2026-12');put(seed)
    expect(await loadWorkspace('test-owner')).toEqual(seed)
    expect(store.reads).toBe(6);expect(store.writes).toBe(0)
  })
  it('creates only missing docs and does not reset data on reload',async()=>{
    const seed=seedWorkspace('2026-12');put(seed)
    store.docs.delete(root+'/masters/paymentMethods')
    const data=await loadWorkspace('test-owner')
    expect(data.categories).toEqual(seed.categories);expect(store.writes).toBe(1)
    store.reads=0;store.writes=0;await loadWorkspace('test-owner')
    expect(store.reads).toBe(6);expect(store.writes).toBe(0)
  })
  it('replaces category budget map instead of retaining removed keys',async()=>{
    const seed=seedWorkspace('2026-12');seed.finance.livingMinor=1000;seed.finance.categoryBudgets={food:500};put(seed)
    const result=await saveWorkspace('test-owner',{key:'finance',value:{...seed.finance,categoryBudgets:{}}},seed)
    expect(result.finance.categoryBudgets).toEqual({})
    expect(store.docs.get(root+'/configs/finance')?.categoryBudgets).toEqual({})
    expect(store.writes).toBe(1);expect(result.finance.revision).toBe(2)
  })
  it('preserves previous assumptions when effective month changes',async()=>{
    const seed=seedWorkspace('2026-12');put(seed)
    const next=await saveWorkspace('test-owner',{key:'finance',value:{...seed.finance,effectiveMonth:'2027-01',salaryMinor:500000}},seed)
    expect(next.finance.effectiveMonth).toBe('2027-01')
    expect(store.docs.get(root+'/monthlyConfigs/2026-12')?.salaryMinor).toBe(0)
    expect(store.writes).toBe(2)
  })
  it('rejects stale revision with no writes',async()=>{
    const seed=seedWorkspace('2026-12');put({...seed,preferences:{...seed.preferences,revision:2}})
    await expect(saveWorkspace('test-owner',{key:'preferences',value:{...seed.preferences,forecastMonths:6}},seed)).rejects.toThrow()
    expect(store.writes).toBe(0)
  })
})
