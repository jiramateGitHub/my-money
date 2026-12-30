import { useQuery,useQueryClient } from '@tanstack/react-query'
import { refetchInvalidated,useMonthlyEntries } from '../transactions/useMonthlyEntries'
import { loadPlanning,planningKey } from '../planning/repository'

export function useFinancialData(uid:string,months:string[]){
  const client=useQueryClient()
  const planning=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal),refetchOnMount:refetchInvalidated})
  const monthly=useMonthlyEntries(uid,months)
  const error=planning.error??monthly.error
  const complete=!!planning.data&&!planning.isError&&monthly.complete&&!client.getQueryState(planningKey(uid))?.isInvalidated
  return {planning:planning.data,entries:complete?monthly.entries:[],complete,error,loading:planning.isPending||monthly.pending||!complete&&!error,fetching:planning.isFetching||monthly.fetching,loaded:monthly.loaded,updatedAt:Math.min(planning.dataUpdatedAt,monthly.updatedAt),refresh:()=>void Promise.all([planning.refetch(),monthly.refresh()])}
}
