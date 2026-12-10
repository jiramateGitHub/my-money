// Client-side routing guard only. Deployed Firestore Rules remain authoritative.
const validUid=(uid:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(uid)
export function parseAllowedUids(config:unknown,legacy:unknown):ReadonlySet<string>{
  const list=typeof config==='string'?config.trim():''
  const fallback=typeof legacy==='string'?legacy.trim():''
  const values=list?list.split(',').map(uid=>uid.trim()):fallback?[fallback]:[]
  // Fail closed for malformed lists; never silently authorize the legacy UID
  // when an explicit nonblank list is invalid.
  return values.length&&values.every(validUid)?new Set(values):new Set<string>()
}
export function isAllowedUid(uid:unknown,allowed:ReadonlySet<string>):boolean{
  return typeof uid==='string'&&allowed.has(uid)
}
export function canAccessWorkspace(requestedUid:string,authenticatedUid:string|null|undefined,allowed:ReadonlySet<string>):boolean{
  return requestedUid===authenticatedUid&&isAllowedUid(authenticatedUid,allowed)
}
