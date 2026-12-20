import { QueryClient } from '@tanstack/react-query'
import { isTransientNetworkError } from './networkErrors'
export const queryClient = new QueryClient({defaultOptions: {
  queries: { staleTime: 10 * 60_000, gcTime: 60 * 60_000, refetchOnWindowFocus: false, refetchOnMount: query => query.state.isInvalidated, refetchOnReconnect: false, retry: (count,error) => count < 1 && isTransientNetworkError(error) },
  mutations: { retry: false },
}})
