import { useQueries,useQuery,type UseQueryResult } from '@tanstack/react-query'
import { loadMonth,transactionsKey } from '../transactions/repository'
import { loadPlanning,planningKey } from '../planning/repository'
import { queryClient } from '../../lib/queryClient'

import type { Entry } from '../transactions/domain'

// A stable combine function keeps the same entries array while only the UI changes.
function combineMonths(results:UseQueryResult<Entry[]>[]){
  const loaded=results.filter(q=>q.data!==undefined).length
  return {
    loaded,
    entries:loaded===results.length?results.flatMap(q=>q.data??[]):[],
    failed:results.some(q=>q.isError),
    error:results.find(q=>q.isError)?.error,
    pending:results.some(q=>q.isPending),
    fetching:results.some(q=>q.isFetching),
    updatedAt:Math.min(...results.map(q=>q.dataUpdatedAt)),
    refresh:()=>Promise.all(results.map(q=>q.refetch())),
  }
}

// Reuse complete caches; refetch only invalidated scopes on mount (not merely aged scopes).
export const refetchInvalidated=(query:{state:{isInvalidated:boolean}})=>query.state.isInvalidated
export function useFinancialData(uid:string,months:string[]){
  const planning=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal),refetchOnMount:refetchInvalidated})
  const monthly=useQueries({queries:months.map(month=>({queryKey:transactionsKey(uid,month),queryFn:({signal}:{signal:AbortSignal})=>loadMonth(uid,month,signal),refetchOnMount:refetchInvalidated})),combine:combineMonths})
  const error=planning.error??monthly.error
  const complete=!!planning.data&&!planning.isError&&monthly.loaded===months.length&&!monthly.failed&&!queryClient.getQueryState(planningKey(uid))?.isInvalidated&&!months.some(m=>queryClient.getQueryState(transactionsKey(uid,m))?.isInvalidated)
  return {planning:planning.data,entries:complete?monthly.entries:[],complete,error,loading:planning.isPending||monthly.pending||!complete&&!error,fetching:planning.isFetching||monthly.fetching,loaded:monthly.loaded,updatedAt:Math.min(planning.dataUpdatedAt,monthly.updatedAt),refresh:()=>void Promise.all([planning.refetch(),monthly.refresh()])}
}
