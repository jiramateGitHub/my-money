import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { measure } from '../../lib/queryMetrics'
import { ownerDb } from '../../lib/firestore'
import { parseWorkspace, seedWorkspace, validateChange } from './schema'
import type { Change, Workspace, WorkspaceKey } from './schema'
const paths: Record<WorkspaceKey,string>={profile:'',categories:'/masters/categories',methods:'/masters/paymentMethods',trips:'/masters/trips',preferences:'/configs/preferences',finance:'/configs/finance'}
const keys=Object.keys(paths) as WorkspaceKey[]

export async function loadWorkspace(uid:string):Promise<Workspace> {
  const db=ownerDb(uid)
  const refs=keys.map(key=>doc(db,'users/'+uid+paths[key]))
  const snapshots=await Promise.all(refs.map(ref=>getDocFromServer(ref)))
  measure('workspace',refs.length,refs.length)
  if(snapshots.every(s=>s.exists()))return parseWorkspace(Object.fromEntries(keys.map((key,i)=>[key,snapshots[i].data()])) as Record<WorkspaceKey,unknown>)
  // First login only: read all before writing, never overwrite existing documents.
  let writes=0
  const initialized=await runTransaction(db,async tx=>{
    const current=await Promise.all(refs.map(ref=>tx.get(ref)))
    measure('workspace init',refs.length,refs.length)
    writes=current.filter(s=>!s.exists()).length
    const defaults=seedWorkspace()
    const result=parseWorkspace(Object.fromEntries(keys.map((key,i)=>[key,current[i].exists()?current[i].data():defaults[key]])) as Record<WorkspaceKey,unknown>)
    keys.forEach((key,i)=>{if(!current[i].exists())tx.set(refs[i],{...result[key],createdAt:serverTimestamp(),updatedAt:serverTimestamp()})})
    return result
  })
  measure('workspace init',0,0,writes)
  return initialized
}
export async function saveWorkspace(uid:string,change:Change,cached:Workspace):Promise<Workspace> {
  const db=ownerDb(uid)
  const root='users/'+uid
  const key=change.key
  const checkedKeys:WorkspaceKey[]= key==='categories'||key==='finance'?['categories','finance']:[key]
  let writes=1
  const saved=await runTransaction(db,async tx=>{
    writes=1
    const fresh={...cached}
    const refs=checkedKeys.map(item=>doc(db,root+paths[item]))
    const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)))
    measure('workspace save',refs.length,refs.length)
    const raw:Record<WorkspaceKey,unknown>={...fresh}
    checkedKeys.forEach((item,i)=>{raw[item]=snapshots[i].data()})
    const latest=parseWorkspace(raw)
    const next=validateChange(latest,change)
    const value={...next[key],revision:latest[key].revision+1}
    if(key==='finance'&&next.finance.effectiveMonth!==latest.finance.effectiveMonth){
      const snapshot=doc(db,root+'/monthlyConfigs/'+latest.finance.effectiveMonth)
      const previous=await tx.get(snapshot)
      measure('workspace save',1,1)
      if(!previous.exists()){writes++;tx.set(snapshot,{...latest.finance,month:latest.finance.effectiveMonth,createdAt:serverTimestamp(),updatedAt:serverTimestamp()})}
    }
    tx.update(doc(db,root+paths[key]),{...value,updatedAt:serverTimestamp()})
    return parseWorkspace({...next,[key]:value})
  })
  measure('workspace save',0,0,writes)
  return saved
}
