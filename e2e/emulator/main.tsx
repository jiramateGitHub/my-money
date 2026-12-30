import { createRoot } from 'react-dom/client'
import { doc,getDocFromServer,setDoc,writeBatch } from 'firebase/firestore'
import { uid,db,anonymous,outsider } from './client'
import { ownerDb } from '../../src/lib/firestore'
import { entry,seedDocuments,balances } from '../../src/features/data/backupFixture'
import { loadWorkspace } from '../../src/features/settings/repository'
import { readBackup,restoreBackup,importRows } from '../../src/features/data/repository'
import { canonical,backupRows,parseBackup,previewImport,tripRows } from '../../src/features/data/domain'
import { csvText } from '../../src/features/transactions/domain'
import { QueryClient,QueryObserver } from '@tanstack/react-query'
import { loadMonth,saveEntry,transactionsKey } from '../../src/features/transactions/repository'
import { applyPlanningResult } from '../../src/features/transactions/refresh'
import { commitPlanning,loadPlanning,planningKey } from '../../src/features/planning/repository'
import { metricsSnapshot,resetMetrics } from '../../src/lib/queryMetrics'
import DataPanel from '../../src/features/data/DataPanel'
import '../../src/index.css'

const root=document.getElementById('root')!
const path=(key:string)=>'users/'+uid+(key?'/'+key:'')
async function denied(operation:Promise<unknown>){
 try{await operation}catch(error){if((error as {code:string}).code==='permission-denied')return;throw error}
 throw Error('Rules allowed an unauthorized request')
}

async function start(){
 if(ownerDb(uid)!==db)throw Error('Unexpected database')
 if(location.search.includes('seed=1')&&uid==='qa-source'){
  const batch=writeBatch(db)
  seedDocuments((key,value)=>batch.set(doc(db,path(key)),value))
  for(let i=0;i<201;i++){
   const {id,...value}=entry(i)
   batch.set(doc(db,path('transactions/'+id)),value)
  }
  await batch.commit()
 }
 const workspace=await loadWorkspace(uid)
 const api={
  async rules(){
   const other=uid==='qa-source'?'qa-target':'qa-source'
   await denied(getDocFromServer(doc(db,'users/'+other)))
   await denied(setDoc(doc(db,'users/'+other+'/transactions/forbidden'),{test:true}))
   await denied(getDocFromServer(doc(anonymous(),path(''))))
   await denied(getDocFromServer(doc(outsider(),'users/qa-unknown')))
  },
  async snapshot(){
   const data=await readBackup(uid)
   const metrics=balances(data)
   const normalized=JSON.stringify(metrics,(_,value)=>value instanceof Map?[...value.entries()]:value)
   return {documents:canonical(backupRows(data)),metrics:normalized,cash:metrics.cash,base:metrics.dashboard.cashBase,count:data.transactions.length}
  },
  async splitReads(){
   const client=new QueryClient()
   const source=entry(0)
   const queryKey=transactionsKey(uid,source.month)
   const queryFn=()=>loadMonth(uid,source.month)
   const before=await client.fetchQuery({queryKey,queryFn})
   const base=await client.fetchQuery({queryKey:planningKey(uid),queryFn:()=>loadPlanning(uid)})
   const stop=new QueryObserver(client,{queryKey,queryFn,staleTime:Infinity}).subscribe(()=>{})
   try{
    const original=before.find(e=>e.id===source.id)!
    const parts=Array.from({length:20},(_,i)=>({id:i?'qa-part-'+i:original.id,date:original.date,title:'QA part '+i,amountMinor:5}))
    const result=await commitPlanning(uid,base,workspace,{kind:'split',source:original,parts})
    resetMetrics()
    await applyPlanningResult(client,uid,base,result)
    const after=client.getQueryData<typeof before>(queryKey)!
    return {count:after.length,added:after.length-before.length,reads:metricsSnapshot().find(m=>m.scope==='ledger')}
   }finally{stop();client.clear()}
  },
  async expenseCycle(){
   const fields=entry(900)
   const id='qa-cycle'
   const totals=async()=>{
    const data=await readBackup(uid)
    const ledger=await loadMonth(uid,fields.month)
    const {cash,dashboard,report,calendar}=balances({...data,transactions:ledger})
    return [cash.cashOut,dashboard.actualOut,report.cashOut,calendar.reduce((n,d)=>n+d.cashOut,0),dashboard.cashBase]
   }
   const created=await saveEntry(uid,{id,fields})
   const added=await totals()
   const changed={...fields,amountMinor:12345}
   const edited=await saveEntry(uid,{id,fields:changed,original:created})
   const updated=await totals()
   await saveEntry(uid,{id,fields:changed,original:edited,remove:true})
   return [added,updated,await totals()]
  },
  async interrupt(file:string){
   const source=parseBackup(file)
   for(let i=201;i<302;i++)source.transactions.push(entry(i))
   const reviewed=await readBackup(uid)
   try{
    await restoreBackup(uid,source,done=>{if(done===100)throw Error('simulated disconnect')},reviewed)
   }catch(error){
    if((error as Error).message!=='simulated disconnect')throw error
    const partial=await readBackup(uid)
    const remaining=await restoreBackup(uid,source,()=>{},partial)
    const final=await readBackup(uid)
    const retry=await restoreBackup(uid,source,()=>{},final)
    return [partial.transactions.length,remaining,final.transactions.length,retry]
   }
   throw Error('Expected interrupted restore')
  },
  sampleCsv(){
   return csvText([entry(600),{...entry(601),type:'income',categoryId:'extra'}],workspace)
  },
  async sampleExistingCsv(amountDelta:number){
   const data=await readBackup(uid)
   const rows=['income','qa-0001'].map(id=>{
    const original=data.transactions.find(entry=>entry.id===id)
    if(!original)throw Error('Missing amount update fixture')
    return {...original,amountMinor:original.amountMinor+amountDelta}
   })
   return csvText(rows,data.workspace)
  },
  async prepare(id:string){
   const reviewed=await readBackup(uid)
   const candidate={...entry(500),id,slipHash:'c'.repeat(64),slipTime:'12:15'}
   const rows=await previewImport(tripRows(csvText([candidate],workspace)),{},workspace,reviewed.transactions)
   if(!rows[0].fields)throw Error('Invalid concurrent import fixture')
   api.commit=()=>importRows(uid,rows,workspace,()=>{},reviewed)
  },
  commit:async():Promise<number>=>{throw Error('Missing preview')},
 }
 Object.assign(window,{qa:api})
 createRoot(root).render(<DataPanel uid={uid} workspace={workspace}/>)
}
start().catch(error=>{root.textContent='Setup failed: '+error.message;throw error})
