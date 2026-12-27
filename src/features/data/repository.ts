import { claimSlip } from '../slips/repository'
import { collection,doc,documentId,getDocFromServer,getDocsFromServer,limit,orderBy,query,runTransaction,serverTimestamp,startAfter } from 'firebase/firestore'
import type { QueryDocumentSnapshot } from 'firebase/firestore'
import { ownerDb } from '../../lib/firestore'
import { measure } from '../../lib/queryMetrics'
import { parseWorkspace,seedWorkspace,financeSchema } from '../settings/schema'
import type { Workspace,WorkspaceKey } from '../settings/schema'
import { transactionSchema } from '../transactions/domain'
import { planSchema,statementSchema,adjustmentSchema,paylaterBillSchema,scenarioSchema } from '../planning/domain'
import { workspacePaths,groups,validateBackup,backupRows,canonical,previewImport,withImportedTrips } from './domain'
import type { Backup,DocumentRow,ImportRow } from './domain'
const root=(uid:string,path:string)=>'users/'+uid+(path?'/'+path:'')
async function all(uid:string,path:string){
 const db=ownerDb(uid),ref=collection(db,root(uid,path)),rows:QueryDocumentSnapshot[]=[]
 let cursor:QueryDocumentSnapshot|undefined
 while(true){const page=await getDocsFromServer(query(ref,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(200)));measure('backup '+path,1,Math.max(1,page.size));rows.push(...page.docs);if(page.size<200)return rows;cursor=page.docs.at(-1)}
}
export async function readBackup(uid:string):Promise<Backup>{
 const db=ownerDb(uid),keys=Object.keys(workspacePaths) as WorkspaceKey[]
 const docs=await Promise.all(keys.map(k=>getDocFromServer(doc(db,root(uid,workspacePaths[k])))))
 measure('backup workspace',keys.length,keys.length)
 const workspace=parseWorkspace(Object.fromEntries(keys.map((k,i)=>[k,docs[i].data()])) as Record<WorkspaceKey,unknown>)
 const [transactions,plans,statements,adjustments,history,paylaterBills,scenarios]=await Promise.all(groups.map(g=>all(uid,g)))
 const entries=transactions.map(s=>transactionSchema.parse({...s.data(),id:s.id}))
 const b:Backup={format:'my-money-backup',schemaVersion:1,exportedAt:new Date().toISOString(),workspace,transactions:entries,planning:{plans:plans.map(s=>planSchema.parse({...s.data(),id:s.id})),statements:statements.map(s=>statementSchema.parse({...s.data(),id:s.id})),adjustments:adjustments.map(s=>adjustmentSchema.parse({...s.data(),occurrenceId:s.id})),financeHistory:history.map(s=>financeSchema.parse(s.data())),entries:entries.filter(e=>e.planningRelevant&&!e.deletedAt),paylaterBills:paylaterBills.map(s=>paylaterBillSchema.parse({...s.data(),id:s.id}))},scenarios:scenarios.map(s=>scenarioSchema.parse({...s.data(),id:s.id}))}
 validateBackup(b);return b
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b)
export function restorePreview(source:Backup,current:Backup){
 validateBackup(source)
 const defaultWorkspace=seedWorkspace(current.workspace.finance.effectiveMonth)
 const currentDocs=backupRows(current)
 const pristine=groups.every(g=>!currentDocs.some(r=>r.path.startsWith(g+'/')))&&equal(current.workspace,defaultWorkspace)
 if(!pristine&&!equal(source.workspace,current.workspace))throw Error('การตั้งค่าปัจจุบันต่างจากไฟล์สำรอง กู้คืนได้เฉพาะพื้นที่ใหม่หรือข้อมูลที่ตรงกัน ไม่เขียนทับ')
 const currentRows=new Map(currentDocs.map(r=>[r.path,r.value]))
 const incoming=backupRows(source)
 const workspaceSet=new Set(Object.values(workspacePaths))
 for(const r of incoming){const old=currentRows.get(r.path);if(old&&!equal(old,r.value)&&!(pristine&&workspaceSet.has(r.path)))throw Error('พบข้อมูล ID เดิมที่ต่างกัน ไม่เขียนทับ: '+r.path.split('/')[0])}
 // Validate merged graph before writing; no destructive replacement.
 const incomingPaths=new Set(incoming.map(r=>r.path))
 const existing=currentDocs.filter(r=>!incomingPaths.has(r.path))
 if(existing.length)throw Error('มีข้อมูลอื่นในพื้นที่ปลายทางที่ไม่ได้อยู่ในไฟล์สำรอง กรุณาใช้พื้นที่ใหม่หรือไฟล์สำรองชุดเดียวกัน')
 return incoming.filter(r=>!equal(currentRows.get(r.path),r.value))
}
function comparable(path:string,value:Record<string,unknown>){
 if(Object.values(workspacePaths).includes(path)||path.startsWith('monthlyConfigs/')){
  const {createdAt,updatedAt,month,...rest}=value;void createdAt;void updatedAt;void month;return rest
 }
 return value
}
export async function restoreBackup(uid:string,source:Backup,progress:(done:number,total:number)=>void){
 const current=await readBackup(uid),rows=restorePreview(source,current)
 const old=new Map(backupRows(current).map(r=>[r.path,r.value]))
 const db=ownerDb(uid)
 const masters=rows.filter(r=>Object.values(workspacePaths).includes(r.path))
 const rest=rows.filter(r=>!Object.values(workspacePaths).includes(r.path))
 const batches:DocumentRow[][]=masters.length?[masters]:[]
 for(let i=0;i<rest.length;i+=100)batches.push(rest.slice(i,i+100))
 let done=0
 for(const batch of batches){
  await runTransaction(db,async tx=>{
   const refs=batch.map(r=>doc(db,root(uid,r.path))),snaps=await Promise.all(refs.map(r=>tx.get(r)))
   measure('restore',refs.length,refs.length)
   for(let i=0;i<batch.length;i++){
    const r=batch[i],prior=old.get(r.path),snap=snaps[i]
    if(snap.exists()!==!!prior||snap.exists()&&!equal(comparable(r.path,snap.data()!),prior))throw Error('ข้อมูลเปลี่ยนระหว่างกู้คืน กรุณาตรวจและลองใหม่')
   }
   const slips=batch.filter(r=>r.path.startsWith('transactions/')&&typeof r.value.slipHash==='string')
   // Read every reservation before staging any writes, including during restore.
   await Promise.all(slips.map(r=>claimSlip(tx,db,uid,String(r.value.slipHash),r.path.split('/')[1])))
   batch.forEach((r,i)=>tx.set(refs[i],r.value))
  })
  done+=batch.length;measure('restore',0,0,batch.length);progress(done,rows.length)
 }
 return done
}
export async function importRows(uid:string,rows:ImportRow[],ws:Workspace,progress:(done:number,total:number)=>void){
 const current=await readBackup(uid)
 if(!equal(current.workspace,ws))throw Error('การตั้งค่าเปลี่ยน กรุณาเปิดตัวอย่างใหม่')
 const selected=rows.filter(r=>r.fields)
 const rechecked=await previewImport(selected.map(r=>r.source),Object.fromEntries(selected.map(r=>[r.source.category,r.fields!.categoryId])),ws,current.transactions)
 if(rechecked.some(r=>!r.fields&&!current.transactions.some(e=>e.id===r.id)))throw Error('พบรายการเปลี่ยนหรืออาจซ้ำ กรุณาเปิดตัวอย่างใหม่')
 const valid=rechecked.filter(r=>r.fields)
 withImportedTrips(ws,valid.map(r=>r.source))
 let trips=ws.trips
 const db=ownerDb(uid)
 let done=0
 for(let i=0;i<valid.length;i+=100){
  const batch=valid.slice(i,i+100)
  const written=await runTransaction(db,async tx=>{
   const refs=batch.map(r=>doc(db,root(uid,'transactions/'+r.id)))
   const category=await tx.get(doc(db,root(uid,workspacePaths.categories)))
   const tripRef=doc(db,root(uid,workspacePaths.trips))
   const tripSnapshot=await tx.get(tripRef)
   const snaps=await Promise.all(refs.map(r=>tx.get(r)))
   measure('import',refs.length+2,refs.length+2)
   if(tripSnapshot.data()?.revision!==trips.revision)throw Error('ข้อมูลทริปเปลี่ยน กรุณาตรวจอีกครั้ง')
   const nextTrips=withImportedTrips({...ws,trips},batch.filter((_,j)=>!snaps[j].exists()).map(r=>r.source)).trips
   const added=nextTrips.items.length!==trips.items.length
   if(added)tx.update(tripRef,{...nextTrips,revision:trips.revision+1,updatedAt:serverTimestamp()})
   if(category.data()?.revision!==ws.categories.revision)throw Error('หมวดหมู่เปลี่ยน กรุณาตรวจอีกครั้ง')
   let n=0
   batch.forEach((r,j)=>{if(snaps[j].exists())return;tx.set(refs[j],{...r.fields,schemaVersion:1,revision:1,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),deletedAt:null});n++})
   return {n,trips:added?{...nextTrips,revision:trips.revision+1}:trips,added}
  })
  trips=written.trips;done+=written.n;measure('import',0,0,written.n+Number(written.added));progress(i+batch.length,valid.length)
 }
 return done
}
