import { useQueries,useQueryClient,type UseQueryResult } from '@tanstack/react-query'
import { loadMonth,transactionsKey } from './repository'
import type { Entry } from './domain'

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

export function useMonthlyEntries(uid:string,months:string[]){
  const client=useQueryClient()
  const monthly=useQueries({queries:months.map(month=>({queryKey:transactionsKey(uid,month),queryFn:({signal}:{signal:AbortSignal})=>loadMonth(uid,month,signal),refetchOnMount:refetchInvalidated})),combine:combineMonths})
  const complete=monthly.loaded===months.length&&!monthly.failed&&!months.some(month=>client.getQueryState(transactionsKey(uid,month))?.isInvalidated)
  return {...monthly,complete,entries:complete?monthly.entries:[]}
}
