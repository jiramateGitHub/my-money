import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { ownerDb } from '../../lib/firestore'
import { parseWorkspace, seedWorkspace, validateChange } from './schema'
import type { Change, Workspace, WorkspaceKey } from './schema'
const paths: Record<WorkspaceKey,string>={profile:'',categories:'/masters/categories',methods:'/masters/paymentMethods',preferences:'/configs/preferences',finance:'/configs/finance'}
const keys=Object.keys(paths) as WorkspaceKey[]

export async function loadWorkspace(uid:string):Promise<Workspace> {
  const db=ownerDb(uid)
  const refs=keys.map(key=>doc(db,'users/'+uid+paths[key]))
  const snapshots=await Promise.all(refs.map(ref=>getDocFromServer(ref)))
  if(snapshots.every(s=>s.exists()))return parseWorkspace(Object.fromEntries(keys.map((key,i)=>[key,snapshots[i].data()])) as Record<WorkspaceKey,unknown>)
  // First login only: read all before writing, never overwrite existing documents.
  return runTransaction(db,async tx=>{
    const current=await Promise.all(refs.map(ref=>tx.get(ref)))
    const defaults=seedWorkspace()
    const result=parseWorkspace(Object.fromEntries(keys.map((key,i)=>[key,current[i].exists()?current[i].data():defaults[key]])) as Record<WorkspaceKey,unknown>)
    keys.forEach((key,i)=>{if(!current[i].exists())tx.set(refs[i],{...result[key],createdAt:serverTimestamp(),updatedAt:serverTimestamp()})})
    return result
  })
}
export async function saveWorkspace(uid:string,change:Change,cached:Workspace):Promise<Workspace> {
  const db=ownerDb(uid)
  const root='users/'+uid
  const key=change.key
  const checkedKeys:WorkspaceKey[]= key==='categories'||key==='finance'?['categories','finance']:[key]
  return runTransaction(db,async tx=>{
    const fresh={...cached}
    const refs=checkedKeys.map(item=>doc(db,root+paths[item]))
    const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)))
    const raw:Record<WorkspaceKey,unknown>={...fresh}
    checkedKeys.forEach((item,i)=>{raw[item]=snapshots[i].data()})
    const latest=parseWorkspace(raw)
    const next=validateChange(latest,change)
    const value={...next[key],revision:latest[key].revision+1}
    if(key==='finance'&&next.finance.effectiveMonth!==latest.finance.effectiveMonth){
      const snapshot=doc(db,root+'/monthlyConfigs/'+latest.finance.effectiveMonth)
      const previous=await tx.get(snapshot)
      if(!previous.exists())tx.set(snapshot,{...latest.finance,month:latest.finance.effectiveMonth,createdAt:serverTimestamp(),updatedAt:serverTimestamp()})
    }
    tx.update(doc(db,root+paths[key]),{...value,updatedAt:serverTimestamp()})
    return parseWorkspace({...next,[key]:value})
  })
}
