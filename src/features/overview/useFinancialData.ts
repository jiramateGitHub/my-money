import { useQueries,useQuery } from '@tanstack/react-query'
import { loadMonth,transactionsKey } from '../transactions/repository'
import { loadPlanning,planningKey } from '../planning/repository'
import { queryClient } from '../../lib/queryClient'

// Reuse complete caches; refetch only invalidated scopes on mount (not merely aged scopes).
export const refetchInvalidated=(query:{state:{isInvalidated:boolean}})=>query.state.isInvalidated
export function useFinancialData(uid:string,months:string[]){
  const planning=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal),refetchOnMount:refetchInvalidated})
  const monthly=useQueries({queries:months.map(month=>({queryKey:transactionsKey(uid,month),queryFn:({signal}:{signal:AbortSignal})=>loadMonth(uid,month,signal),refetchOnMount:refetchInvalidated}))})
  const error=planning.error??monthly.find(q=>q.isError)?.error
  const complete=!!planning.data&&!planning.isError&&monthly.every(q=>q.data!==undefined&&!q.isError)&&!queryClient.getQueryState(planningKey(uid))?.isInvalidated&&!months.some(m=>queryClient.getQueryState(transactionsKey(uid,m))?.isInvalidated)
  return {planning:planning.data,entries:complete?monthly.flatMap(q=>q.data??[]):[],complete,error,loading:planning.isPending||monthly.some(q=>q.isPending)||!complete&&!error,fetching:planning.isFetching||monthly.some(q=>q.isFetching),loaded:monthly.filter(q=>q.data!==undefined).length,updatedAt:Math.min(planning.dataUpdatedAt,...monthly.map(q=>q.dataUpdatedAt)),refresh:()=>void Promise.all([planning.refetch(),...monthly.map(q=>q.refetch())])}
}
