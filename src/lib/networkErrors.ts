export function errorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
}
export const isTransientNetworkError = (error: unknown) => ['unavailable','deadline-exceeded'].includes(errorCode(error))
