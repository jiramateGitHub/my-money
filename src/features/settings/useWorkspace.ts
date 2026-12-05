import { useQuery } from '@tanstack/react-query'
import { loadWorkspace } from './repository'
export const workspaceKey=(uid:string)=>['uid',uid,'workspace'] as const
export function useWorkspace(uid:string){
  return useQuery({queryKey:workspaceKey(uid),queryFn:()=>loadWorkspace(uid),staleTime:30*60_000})
}
