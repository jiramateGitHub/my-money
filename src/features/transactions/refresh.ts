import type { QueryClient } from '@tanstack/react-query'
import type { PlanningData } from '../planning/domain'
import { planningKey,type PlanningResult } from '../planning/repository'
import { transactionsKey,tripTransactionsKey } from './repository'

export async function applyPlanningResult(client:QueryClient,uid:string,base:PlanningData,result:PlanningResult){
  const key=planningKey(uid)
  const state=client.getQueryState(key)
  const refresh=(queryKey:readonly string[])=>client.invalidateQueries({queryKey,exact:true})
  const pending:Promise<void>[]=[]
  // Keep a newer snapshot or outstanding invalidation if another write crossed this one.
  if(state?.data===base&&state.status==='success'&&!state.isInvalidated&&state.fetchStatus==='idle'){
    client.setQueryData(key,result.data)
  }else if(state){
    pending.push(refresh(key))
  }
  const months=new Set<string>(),trips=new Set<string>()
  for(const {entry,oldMonth,oldTripId} of result.entries){
    months.add(entry.month)
    if(oldMonth)months.add(oldMonth)
    if(entry.tripId)trips.add(entry.tripId)
    if(oldTripId)trips.add(oldTripId)
  }
  for(const month of months)pending.push(refresh(transactionsKey(uid,month)))
  for(const trip of trips)pending.push(refresh(tripTransactionsKey(uid,trip)))
  await Promise.all(pending)
}
