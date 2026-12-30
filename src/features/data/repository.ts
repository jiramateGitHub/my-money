import { collection,doc,documentId,getDocFromServer,getDocsFromServer,limit,orderBy,query,runTransaction,serverTimestamp,startAfter } from 'firebase/firestore'
import type { QueryDocumentSnapshot,Firestore,Transaction } from 'firebase/firestore'
import { ownerDb } from '../../lib/firestore'
import { measure } from '../../lib/queryMetrics'
import { parseWorkspace,seedWorkspace,financeSchema } from '../settings/schema'
import type { Workspace,WorkspaceKey } from '../settings/schema'
import { transactionSchema } from '../transactions/domain'
import { planSchema,statementSchema,adjustmentSchema,paylaterBillSchema,scenarioSchema } from '../planning/domain'
import { workspacePaths,groups,validateBackup,backupRows,canonical,previewImport,previewExistingChanges,withImportedTrips,configAuditSchema } from './domain'
import type { Backup,ConfigAudit,DocumentRow,ExistingCsvMode,ImportRow } from './domain'
const root=(uid:string,path:string)=>'users/'+uid+(path?'/'+path:'')
async function all(uid:string,path:string){
 const db=ownerDb(uid),ref=collection(db,root(uid,path)),rows:QueryDocumentSnapshot[]=[]
 let cursor:QueryDocumentSnapshot|undefined
 while(true){const page=await getDocsFromServer(query(ref,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(200)));measure('backup '+path,1,Math.max(1,page.size));rows.push(...page.docs);if(page.size<200)return rows;cursor=page.docs.at(-1)}
}
export async function readBackup(uid:string):Promise<Backup>{
 return readSnapshot(uid,true)
}
async function readSnapshot(uid:string,retrySlipMismatch:boolean):Promise<Backup>{
 const db=ownerDb(uid),keys=Object.keys(workspacePaths) as WorkspaceKey[]
 const docs=await Promise.all(keys.map(k=>getDocFromServer(doc(db,root(uid,workspacePaths[k])))))
 measure('backup workspace',keys.length,keys.length)
 const workspace=parseWorkspace(Object.fromEntries(keys.map((k,i)=>[k,docs[i].data()])) as Record<WorkspaceKey,unknown>)
 const records=Object.fromEntries(await Promise.all(groups.map(async g=>[g,await all(uid,g)] as const)))
 const {transactions,plans,statements,adjustments,monthlyConfigs:history,paylaterBills,scenarios}=records
 const entries=transactions.map(s=>transactionSchema.parse({...s.data(),id:s.id}))
 const configAudit:ConfigAudit={}
 function audit(path:string,raw:Record<string,unknown>){
  const timestamps=configAuditSchema.parse(raw)
  if(timestamps.createdAt||timestamps.updatedAt)configAudit[path]=timestamps
 }
 keys.forEach((k,i)=>audit(workspacePaths[k],docs[i].data()!))
 for(const snapshot of history){
  const raw=snapshot.data()
  if(snapshot.id!==raw.effectiveMonth||raw.month!==undefined&&raw.month!==snapshot.id)throw Error('เดือนของประวัติงบไม่ตรงกับรหัสเอกสาร')
  audit('monthlyConfigs/'+snapshot.id,raw)
 }
 const b:Backup={
  format:'my-money-backup',schemaVersion:1,exportedAt:new Date().toISOString(),workspace,transactions:entries,
  planning:{
   plans:plans.map(s=>planSchema.parse({...s.data(),id:s.id})),
   statements:statements.map(s=>statementSchema.parse({...s.data(),id:s.id})),
   adjustments:adjustments.map(s=>adjustmentSchema.parse({...s.data(),occurrenceId:s.id})),
   financeHistory:history.map(s=>financeSchema.parse(s.data())),
   entries:entries.filter(e=>e.planningRelevant&&!e.deletedAt),
   paylaterBills:paylaterBills.map(s=>paylaterBillSchema.parse({...s.data(),id:s.id})),
  },
  scenarios:scenarios.map(s=>scenarioSchema.parse({...s.data(),id:s.id})),
 }
 if(Object.keys(configAudit).length)b.configAudit=configAudit
 validateBackup(b)
 // The index is derived, but an orphan or misdirected reservation cannot be recovered from JSON.
 const guards=await all(uid,'slipReferences')
 const expected=new Map(entries.flatMap(e=>e.slipHash?[[e.slipHash,e.id] as const]:[]))
 if(guards.length!==expected.size||guards.some(s=>!expected.has(s.id)||expected.get(s.id)!==s.data().transactionId)){
  // A competing commit can land between the ledger and index queries.
  if(retrySlipMismatch)return readSnapshot(uid,false)
  throw Error('ข้อมูลป้องกันสลิปซ้ำไม่ตรงกับรายการ กรุณาตรวจสอบก่อนดำเนินการ')
 }
 return b
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b)
// Compare document contents, not export time or query order. The user backed up this exact preview.
function assertReviewed(current:Backup,reviewed?:Backup){
 if(!reviewed)return
 const expected=new Map(backupRows(reviewed).map(r=>[r.path,r.value]))
 const actual=backupRows(current)
 if(expected.size!==actual.length||!equal(reviewed.configAudit,current.configAudit)||
    actual.some(r=>!equal(r.value,expected.get(r.path))))
  throw Error('ข้อมูลเปลี่ยนหลังเปิดตัวอย่าง กรุณาตรวจรายการและสำรองข้อมูลล่าสุดอีกครั้ง')
}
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
 return incoming.filter(r=>!equal(currentRows.get(r.path),r.value)||
  (pristine&&workspaceSet.has(r.path)&&source.configAudit?.[r.path]&&!equal(source.configAudit[r.path],current.configAudit?.[r.path])))
}
function comparable(path:string,value:Record<string,unknown>){
 if(Object.values(workspacePaths).includes(path)||path.startsWith('monthlyConfigs/')){
  const {createdAt,updatedAt,month,...rest}=value;void createdAt;void updatedAt;void month;return rest
 }
 return value
}
function restoreBatches(rows:DocumentRow[],source:Backup){
 const masters=rows.filter(r=>Object.values(workspacePaths).includes(r.path))
 const rest=rows.filter(r=>!Object.values(workspacePaths).includes(r.path))
 const batches:DocumentRow[][]=masters.length?[masters]:[]
 // Both ends are required by validateBackup. Never leave a plan without its origin on retry.
 const remaining=new Map(rest.map(r=>[r.path,r]))
 const origins=new Map<string,string>()
 for(const p of source.planning.plans){
  if(p.kind==='installment'&&p.terms.originTransactionId)origins.set('plans/'+p.id,'transactions/'+p.terms.originTransactionId)
 }
 let batch:DocumentRow[]=[]
 for(const row of remaining.values()){
  const originPath=origins.get(row.path)
  const origin=originPath?remaining.get(originPath):undefined
  if(batch.length+(origin?2:1)>100){batches.push(batch);batch=[]}
  batch.push(row)
  if(origin){batch.push(origin);remaining.delete(origin.path)}
 }
 if(batch.length)batches.push(batch)
 return batches
}
async function reserveSlips(tx:Transaction,db:Firestore,uid:string,slips:{id:string;hash:string}[]){
 if(!slips.length)return
 const guards=slips.map(s=>doc(db,root(uid,'slipReferences/'+s.hash)))
 const reservations=await Promise.all(guards.map(ref=>tx.get(ref)))
 measure('slip references',guards.length,guards.length)
 if(reservations.some(s=>s.exists()))throw Error('เลขที่รายการนี้เคยบันทึกแล้ว รวมถึงรายการที่ลบไปแล้ว')
 guards.forEach((ref,i)=>tx.set(ref,{transactionId:slips[i].id}))
}
export async function restoreBackup(uid:string,source:Backup,progress:(done:number,total:number)=>void,reviewed?:Backup){
 const current=await readBackup(uid)
 assertReviewed(current,reviewed)
 const rows=restorePreview(source,current)
 const old=new Map(backupRows(current).map(r=>[r.path,r.value]))
 const db=ownerDb(uid)
 const batches=restoreBatches(rows,source)
 const keys=Object.keys(workspacePaths) as WorkspaceKey[]
 let done=0
 for(const batch of batches){
  await runTransaction(db,async tx=>{
   // Masters are written together first. Data batches depend on all six, even unchanged ones.
   const expected=done===0?current.workspace:source.workspace
   const paths=[...new Set([...Object.values(workspacePaths),...batch.map(r=>r.path)])]
   const snaps=new Map(await Promise.all(paths.map(async path=>[path,await tx.get(doc(db,root(uid,path)))] as const)))
   measure('restore',paths.length,paths.length)
   for(const key of keys){
    const path=workspacePaths[key],value=snaps.get(path)?.data()
    if(!value||!equal(comparable(path,value),expected[key]))throw Error('การตั้งค่าเปลี่ยนระหว่างกู้คืน กรุณาตรวจตัวอย่างใหม่')
   }
   for(let i=0;i<batch.length;i++){
    const r=batch[i],prior=old.get(r.path),snap=snaps.get(r.path)!
    if(snap.exists()!==!!prior||snap.exists()&&!equal(comparable(r.path,snap.data()!),prior))throw Error('ข้อมูลเปลี่ยนระหว่างกู้คืน กรุณาตรวจและลองใหม่')
   }
   await reserveSlips(tx,db,uid,batch.flatMap(r=>r.path.startsWith('transactions/')&&typeof r.value.slipHash==='string'?
    [{id:r.path.split('/')[1],hash:r.value.slipHash}]:[]))
   batch.forEach(r=>{
    const audit=source.configAudit?.[r.path]??current.configAudit?.[r.path]
    const month=r.path.startsWith('monthlyConfigs/')?{month:r.value.effectiveMonth}:{}
    tx.set(doc(db,root(uid,r.path)),{...r.value,...month,...audit})
   })
  })
  done+=batch.length;measure('restore',0,0,batch.length);progress(done,rows.length)
 }
 if(done){
  const verified=await readBackup(uid)
  if(restorePreview(source,verified).length)throw Error('กู้คืนยังไม่ครบ กรุณาตรวจสอบและลองไฟล์เดิมอีกครั้ง')
 }
 return done
}
export async function importRows(uid:string,rows:ImportRow[],ws:Workspace,progress:(done:number,total:number)=>void,reviewed?:Backup){
 const current=await readBackup(uid)
 assertReviewed(current,reviewed)
 if(!equal(current.workspace,ws))throw Error('การตั้งค่าเปลี่ยน กรุณาเปิดตัวอย่างใหม่')
 const selected=rows.filter(r=>r.fields)
 const rechecked=await previewImport(selected.map(r=>r.source),Object.fromEntries(selected.map(r=>[r.source.category,r.fields!.categoryId])),ws,current.transactions)
 if(rechecked.some((r,i)=>r.id!==selected[i].id||(!r.alreadyPresent&&!equal(r.fields,selected[i].fields))))throw Error('พบรายการเปลี่ยนหรืออาจซ้ำ กรุณาเปิดตัวอย่างใหม่')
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
   const methods=await tx.get(doc(db,root(uid,workspacePaths.methods)))
   const tripRef=doc(db,root(uid,workspacePaths.trips))
   const tripSnapshot=await tx.get(tripRef)
   const snaps=await Promise.all(refs.map(r=>tx.get(r)))
   measure('import',refs.length+3,refs.length+3)
   if(snaps.some(s=>s.exists()))throw Error('มีรายการเพิ่มระหว่างนำเข้า กรุณาตรวจตัวอย่างใหม่')
   if(methods.data()?.revision!==ws.methods.revision)throw Error('วิธีชำระเปลี่ยน กรุณาตรวจอีกครั้ง')
   if(category.data()?.revision!==ws.categories.revision)throw Error('หมวดหมู่เปลี่ยน กรุณาตรวจอีกครั้ง')
   if(tripSnapshot.data()?.revision!==trips.revision)throw Error('ข้อมูลทริปเปลี่ยน กรุณาตรวจอีกครั้ง')
   const nextTrips=withImportedTrips({...ws,trips},batch.map(r=>r.source)).trips
   const added=nextTrips.items.length!==trips.items.length
   await reserveSlips(tx,db,uid,batch.flatMap(r=>r.fields?.slipHash?[{id:r.id,hash:r.fields.slipHash}]:[]))
   if(added)tx.update(tripRef,{...nextTrips,revision:trips.revision+1,updatedAt:serverTimestamp()})
   batch.forEach((r,j)=>tx.set(refs[j],{...r.fields,schemaVersion:1,revision:1,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),deletedAt:null}))
   return {n:batch.length,trips:added?{...nextTrips,revision:trips.revision+1}:trips,added}
  })
  trips=written.trips;done+=written.n;measure('import',0,0,written.n+Number(written.added));progress(i+batch.length,valid.length)
 }
 return done
}

export async function applyExistingChanges(uid:string,operation:ExistingCsvMode,selected:ImportRow[],progress:(done:number,total:number)=>void,reviewed:Backup){
 const current=await readBackup(uid)
 assertReviewed(current,reviewed)
 const rechecked=previewExistingChanges(selected.map(row=>row.source),current.workspace,current.transactions,operation)
 const deleting=operation==='delete'
 const stale='รายการเปลี่ยนหลังเปิดตัวอย่าง กรุณาตรวจ'+(deleting?'รายการที่จะลบ':'ยอดเดิมและยอดใหม่')+'อีกครั้ง'
 const originals=new Map(current.transactions.map(entry=>[entry.id,entry]))
 const changes=rechecked.map((row,i)=>{
  const original=originals.get(row.id), previous=selected[i]
  if(!original||!row.fields||previous.operation!==operation||row.id!==previous.id||original.amountMinor!==previous.previousAmountMinor||!equal(row.fields,previous.fields))throw Error(stale)
  return {original,amountMinor:row.fields.amountMinor}
 })
 const db=ownerDb(uid)
 let done=0
 for(let i=0;i<changes.length;i+=100){
  const batch=changes.slice(i,i+100)
  await runTransaction(db,async tx=>{
   const refs=batch.map(({original})=>doc(db,root(uid,'transactions/'+original.id)))
   const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)))
   const scope=deleting?'CSV soft delete':'CSV amount update'
   measure(scope,refs.length,refs.length)
   for(const [j,snapshot] of snapshots.entries()){
    if(!snapshot.exists()||!equal(transactionSchema.parse({...snapshot.data(),id:snapshot.id}),batch[j].original))throw Error(stale)
   }
   batch.forEach(({original,amountMinor},j)=>{
    const patch=deleting?{deletedAt:serverTimestamp(),planningRelevant:false}:{amountMinor}
    tx.update(refs[j],{...patch,revision:original.revision+1,updatedAt:serverTimestamp()})
   })
  })
  done+=batch.length
  measure(deleting?'CSV soft delete':'CSV amount update',0,0,batch.length)
  progress(done,changes.length)
 }
 return done
}
