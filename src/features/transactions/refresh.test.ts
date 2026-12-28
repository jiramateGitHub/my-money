import { QueryClient,QueryObserver } from '@tanstack/react-query'
import { expect,it,vi } from 'vitest'
import { entry } from '../data/backupFixture'
import { emptyPlanning } from '../planning/domain'
import { planningKey } from '../planning/repository'
import { transactionsKey,tripTransactionsKey } from './repository'
import { applyPlanningResult } from './refresh'

const uid='qa',key=planningKey(uid)

it('refreshes each affected active month and trip once and leaves unrelated scopes alone',async()=>{
  const client=new QueryClient({defaultOptions:{queries:{staleTime:Infinity}}})
  const base=emptyPlanning()
  client.setQueryData(key,base)
  const watched=[transactionsKey(uid,'2026-12'),transactionsKey(uid,'2026-11'),
    tripTransactionsKey(uid,'new'),tripTransactionsKey(uid,'other'),transactionsKey('other','2026-12')]
  const oldTrip=tripTransactionsKey(uid,'old')
  client.setQueryData(oldTrip,[])
  const observers=watched.map(queryKey=>{
    const queryFn=vi.fn(async()=>[])
    client.setQueryData(queryKey,[])
    const observer=new QueryObserver(client,{queryKey,queryFn})
    return {queryFn,stop:observer.subscribe(()=>{})}
  })
  try{
    const entries=Array.from({length:20},(_,i)=>({entry:{...entry(i),tripId:'new'},
      oldMonth:i===0?'2026-11':undefined,oldTripId:i===0?'old':undefined}))
    await applyPlanningResult(client,uid,base,{data:base,entries})
    expect(observers.map(o=>o.queryFn.mock.calls.length)).toEqual([1,1,1,0,0])
    expect(client.getQueryState(oldTrip)?.isInvalidated).toBe(true)
  }finally{
    observers.forEach(o=>o.stop())
    client.clear()
  }
})

it('uses the committed plan without rereading it and refreshes if a newer snapshot intervened',async()=>{
  const client=new QueryClient()
  const base=emptyPlanning(),saved={...base,entries:[entry(1)]},newer={...base,entries:[entry(2)]}
  client.setQueryData(key,base)
  const queryFn=vi.fn(async()=>newer)
  const stop=new QueryObserver(client,{queryKey:key,queryFn,staleTime:Infinity}).subscribe(()=>{})
  try{
    await applyPlanningResult(client,uid,base,{data:saved,entries:[]})
    expect(client.getQueryData(key)).toEqual(saved)
    expect(queryFn).not.toHaveBeenCalled()
    await applyPlanningResult(client,uid,base,{data:base,entries:[]})
    expect(queryFn).toHaveBeenCalledTimes(1)
    expect(client.getQueryData(key)).toEqual(newer)
  }finally{stop();client.clear()}
})
