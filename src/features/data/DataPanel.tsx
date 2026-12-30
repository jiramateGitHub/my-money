import { useEffect, useRef, useState } from 'react'
import { Check, Database, Download, FileSpreadsheet, FileUp, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { queryClient } from '../../lib/queryClient'
import { dataError } from '../../lib/errors'
import { currentMonth } from '../../lib/dates'
import { sortEntries, sumMinor } from '../transactions/domain'
import { loadMonth } from '../transactions/repository'
import type { Workspace } from '../settings/schema'
import { backupFile,parseBackup,tripRows,previewImport,previewExistingChanges,suggestedMapping,withImportedTrips } from './domain'
import { downloadFile,downloadTransactionsCsv,maxDataBytes,localTime } from './files'
import type { Backup,DocumentRow,ImportRow,SourceRow } from './domain'
import { readBackup,restorePreview,restoreBackup,importRows,applyExistingChanges } from './repository'
import { DeleteSummary,ImportReview,ImportSummary,RestoreSummary,UpdateSummary } from './DataPreview'
import './data.css'

const repository={readBackup,restoreBackup,importRows,applyExistingChanges,loadMonth}
type Mode='import'|'restore'|'update'|'delete'
type Props={uid:string;workspace:Workspace;operations?:typeof repository}
type DialogProps=Required<Props>&{mode:Mode;onClose:()=>void;onDone:(s:string)=>void;download:(b:Backup)=>void}
const stages=['เลือกไฟล์','ตรวจรายการ','ยืนยัน']
const modeLabels={
 import:{action:'นำเข้า',title:'นำเข้ารายการจาก CSV',check:'ตรวจตัวอย่างและรายการซ้ำ',file:'เลือก CSV จากรายการรับจ่าย รายงาน หรือไฟล์ทริปแบบเดิม'},
 restore:{action:'กู้คืน',title:'กู้คืนข้อมูลสำรอง',check:'ตรวจข้อมูลกู้คืน',file:'เลือกไฟล์สำรอง My Money สำหรับพื้นที่ใหม่หรือกู้ต่อจากไฟล์เดิม'},
 update:{action:'อัปเดต',title:'อัปเดตยอดจาก CSV',check:'ตรวจยอดเดิมและยอดใหม่',file:'ใช้ CSV ที่ส่งออกจาก My Money แล้วแก้เฉพาะคอลัมน์จำนวนเงิน (บาท)'},
 delete:{action:'ลบ',title:'ลบรายการจาก CSV',check:'ตรวจรายการที่จะลบ',file:'เลือก CSV ที่ส่งออกจาก My Money โดยใช้วัน ยอด และข้อมูลเดิมของรายการที่จะลบ'},
}

function DataDialog({uid,workspace,mode,onClose,onDone,download,operations}:DialogProps){
 const csv=mode!=='restore'
 const existingMode=mode==='update'||mode==='delete'?mode:null
 const {action,title,check,file:fileHint}=modeLabels[mode]
 const input=useRef<HTMLInputElement>(null)
 const heading=useRef<HTMLOListElement>(null)
 const [step,setStep]=useState(0)
 const [fileName,setFileName]=useState('')
 const [rows,setRows]=useState<SourceRow[]>([])
 const [mapping,setMapping]=useState<Record<string,string>>({})
 const [preview,setPreview]=useState<ImportRow[]>([])
 const [excluded,setExcluded]=useState(new Set<number>())
 const [source,setSource]=useState<Backup|null>(null)
 const [backup,setBackup]=useState<Backup|null>(null)
 const [changes,setChanges]=useState<DocumentRow[]>([])
 const [saved,setSaved]=useState(false)
 const [confirmed,setConfirmed]=useState(false)
 const [needsReview,setNeedsReview]=useState(false)
 const [busy,setBusy]=useState(false)
 const [issue,setIssue]=useState('')
 const [progress,setProgress]=useState<{done:number;total:number}|null>(null)
 const categories=workspace.categories.items.filter(c=>c.type==='expense'&&!c.archived&&c.purpose!=='credit')
 const standard=!!rows[0]?.standard
 const names=standard?[]:[...new Set(rows.map(r=>r.category))]
 const selected=preview.filter(r=>r.fields&&!excluded.has(r.source.row))
 const canCheck=existingMode?standard:csv?standard||Object.values(mapping).some(Boolean):!!source
 const count=csv?selected.length:changes.length

 useEffect(()=>{
  heading.current?.closest('.editor-body')?.scrollTo(0,0)
  if(step)heading.current?.focus({preventScroll:true})
 },[step])

 function go(next:number){
  setIssue('')
  setSaved(false)
  setConfirmed(false)
  setNeedsReview(false)
  setProgress(null)
  setStep(next)
 }
 async function choose(file:File){
  setBusy(true)
  go(0)
  setFileName(file.name)
  setRows([])
  setExcluded(new Set())
  setSource(null)
  setMapping({})
  setBackup(null)
  setPreview([])
  setChanges([])
  try{
   if(file.size>maxDataBytes)throw Error('ไฟล์ต้องไม่เกิน 20 MB')
   if(file.name.toLowerCase().endsWith(csv?'.json':'.csv'))throw Error(csv?'ไฟล์ JSON ใช้กับปุ่มกู้คืน JSON':'ไฟล์ CSV ใช้กับปุ่มนำเข้า CSV')
   const text=await file.text()
   if(csv){
    const data=tripRows(text)
    if(!data.length)throw Error('ไม่พบรายการในไฟล์')
    if(existingMode&&!data[0].standard)throw Error('ใช้ My Money CSV รุ่น 1 เพื่อจับคู่รายการเดิม')
    if(!data[0].standard&&data.length>5000)throw Error('CSV ทริปรองรับไม่เกิน 5,000 แถว')
    if(!existingMode)withImportedTrips(workspace,data)
    setRows(data)
    setMapping(data[0].standard?{}:suggestedMapping(data,workspace))
   }else setSource(parseBackup(text))
  }catch(e){setIssue(e instanceof SyntaxError?'เปิดไฟล์ไม่ได้ กรุณาเลือกไฟล์สำรอง JSON ที่สมบูรณ์':dataError(e))}
  finally{setBusy(false)}
 }
 async function prepare(){
  if(!canCheck||busy)return
  setBusy(true)
  setIssue('')
  try{
   const current=await operations.readBackup(uid)
   if(csv){
    const result=existingMode?previewExistingChanges(rows,current.workspace,current.transactions,existingMode):await previewImport(rows,mapping,current.workspace,current.transactions)
    sumMinor(result.map(r=>r.fields?.amountMinor??0))
    if(existingMode){
     sumMinor(result.map(r=>r.fields?r.previousAmountMinor??0:0))
     setExcluded(new Set(result.map(r=>r.source.row)))
    }else if(preview.length){
     const approved=new Set(selected.map(r=>r.source.row))
     setExcluded(new Set(result.filter(r=>!approved.has(r.source.row)).map(r=>r.source.row)))
    }
    setPreview(result)
   }else if(source)setChanges(restorePreview(source,current))
   setBackup(current)
   go(1)
  }catch(e){setIssue(dataError(e))}
  finally{setBusy(false)}
 }
 async function save(){
  if(step!==2||busy||needsReview||!backup||!saved||!confirmed||!count||(!csv&&!source))throw Error('กรุณาตรวจข้อมูล สำรอง และยืนยันก่อน')
  const update=(done:number,total:number)=>setProgress({done,total})
  try{
   const n=existingMode?await operations.applyExistingChanges(uid,existingMode,selected,update,backup):csv
    ?await operations.importRows(uid,selected,backup.workspace,update,backup):await operations.restoreBackup(uid,source!,update,backup)
   onDone(action+'สำเร็จ '+n+(csv?' รายการ':' เอกสาร'))
  }catch(e){
   setConfirmed(false)
   setSaved(false)
   setNeedsReview(true)
   throw e
  }finally{await queryClient.invalidateQueries({queryKey:['uid',uid],refetchType:'active'})}
 }
 function toggle(row:number){
  setExcluded(previous=>{
   const next=new Set(previous)
   if(next.has(row))next.delete(row)
   else next.add(row)
   return next
  })
 }
 const needsSelection=existingMode&&step===1&&count===0&&preview.some(row=>row.fields)
 const label=needsReview?(busy?'กำลังตรวจ…':'ตรวจตัวอย่างใหม่'):step===0?(busy?'กำลังตรวจ…':check):
  step===1?(count||needsSelection?'ไปขั้นยืนยัน ('+count+')':'เสร็จสิ้น'):'ยืนยัน'+action
 return <Editor title={title} onClose={()=>{if(!busy)onClose()}}
   onBack={step&&!busy?()=>go(needsReview?0:step-1):undefined} onNext={step===0||needsReview?prepare:step===1?(count?()=>go(2):onClose):undefined}
   saveLabel={label} saveDisabled={busy||!!needsSelection||(step===0&&!canCheck)||(step===2&&!needsReview&&(!saved||!confirmed||!count))} onSave={save}>
   <div className="data-flow data-stack">
    <ol className="data-stages" ref={heading} tabIndex={-1} aria-label="ขั้นตอน">
     {stages.map((name,i)=><li key={name} aria-current={i===step?'step':undefined}><span>{i<step?<Check size={15}/>:i+1}</span>{name}</li>)}
    </ol>
    {needsReview?<p className="data-hint">{existingMode?'บางรายการอาจ'+action+'แล้ว ตรวจตัวอย่างใหม่กับข้อมูลปัจจุบันและเลือกรายการอีกครั้ง':'ยังยืนยันผลไม่ได้ บางรายการอาจบันทึกแล้ว ตรวจไฟล์เดิมกับข้อมูลล่าสุดก่อนทำต่อ ระบบจะข้ามรายการที่มีอยู่แล้ว'}</p>:step===0?<div className="data-stack">
     <p>{fileHint}</p>
     <input hidden type="file" ref={input} accept={csv?'.csv,text/csv':'.json,application/json'} onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if(file)void choose(file)
     }}/>
     <button type="button" disabled={busy} data-initial-focus className="data-file" onClick={()=>input.current?.click()}>
      <FileUp size={25}/><strong>{fileName||'เลือกไฟล์ '+(csv?'CSV':'JSON')}</strong>
      <span>{fileName?'เปลี่ยนไฟล์':(csv?'UTF-8 · ':'')+'ไม่เกิน 20 MB'}</span>
     </button>
     {!!rows.length&&<h3>{standard?'My Money CSV รุ่น 1':'จับคู่หมวดหมู่ทริป'} · {rows.length} แถว</h3>}
     {standard&&<p className="small muted">{existingMode?'ระบบจับคู่รายการเดิมด้วย transactionId เพื่อให้คุณตรวจและเลือกทีละแถว':'ตรวจหมวดหมู่และวิธีชำระตามรหัส ข้ามรายการเดิม บัตร หนี้ และรายการที่เชื่อมแผน'}</p>}
     {!!names.length&&<div className="data-mapping">{names.map(name=><SearchSelect key={name} label={name||'ไม่ระบุหมวด'} value={mapping[name]??''}
       disabled={busy||/บัตรเครดิต|สินเชื่อ|ผ่อน|หนี้/i.test(name)} options={[{value:'',label:'ข้าม / ยังไม่ทราบ'},...categories.map(c=>({value:c.id,label:c.name}))]}
       onChange={id=>setMapping(old=>({...old,[name]:id}))}/>)}</div>}
     {source&&<p>สำรองเมื่อ {localTime(source.exportedAt)} · {source.transactions.length} รายการ</p>}
     <p className="data-hint">ขั้นตรวจสอบจะอ่านข้อมูลปัจจุบันเพื่อเทียบกับไฟล์ ยังไม่มีการบันทึกหรือเขียนทับ</p>
    </div>:<>
     <p className="data-filename">{fileName}</p>
     {mode==='delete'?<DeleteSummary selected={selected} total={preview.length}/>:mode==='update'?<UpdateSummary selected={selected} total={preview.length}/>:csv
      ?<ImportSummary selected={selected} total={preview.length}/>:source&&<RestoreSummary source={source} changes={changes} compact={step===2}/>}
     {step===1&&csv&&<ImportReview rows={preview} excluded={excluded} toggle={toggle} mode={existingMode??'import'}/>}
     {step===2&&backup&&<div className="data-confirm data-stack">
      <h3>สำรองข้อมูลปัจจุบันก่อน{action}</h3>
      {mode==='delete'&&<p className="small">ระบบจะตัดรายการที่เลือกออกจากยอดสรุปและเก็บประวัติการลบไว้ พื้นที่เดิมยังไม่มีปุ่มเลิกทำการลบ</p>}
      <p className="small">ปิดแท็บอื่นและหยุดแก้ไขจากอุปกรณ์อื่นจนเสร็จ หากขัดข้อง ให้ตรวจข้อมูลอีกครั้งด้วยไฟล์เดิม</p>
      <button type="button" className="button" onClick={()=>{
       setConfirmed(false)
       try{download(backup);setSaved(true);setIssue('')}catch(e){setSaved(false);setIssue(dataError(e))}
      }}><Download size={17}/>{saved?'ดาวน์โหลดสำรองอีกครั้ง':'ดาวน์โหลดข้อมูลสำรองปัจจุบัน'}</button>
      <label className="checkline"><input type="checkbox" checked={confirmed} disabled={!saved} onChange={e=>setConfirmed(e.target.checked)}/>
       ตรวจไฟล์ที่ดาวน์โหลดแล้ว และยืนยัน{action} {count} {csv?'รายการ':'เอกสาร'}</label>
     </div>}
    </>}
    {issue&&<p role="alert" className="error-text">{issue}</p>}
    {progress&&<div role="status"><progress value={progress.done} max={progress.total}/> {progress.done} / {progress.total}</div>}
   </div>
 </Editor>
}

export default function DataPanel({uid,workspace,operations=repository}:Props){
 const key='my-money:last-backup:'+uid
 const [last,setLast]=useState(()=>{try{return localStorage.getItem(key)}catch{return null}})
 const [mode,setMode]=useState<Mode|null>(null)
 const [exporting,setExporting]=useState(false)
 const [month,setMonth]=useState(currentMonth)
 const [busy,setBusy]=useState(false)
 const [message,setMessage]=useState('')
 const [issue,setIssue]=useState('')
 function download(b:Backup){
  downloadFile(backupFile(b),'my-money-'+b.exportedAt.slice(0,10)+'.backup.json')
  setLast(b.exportedAt)
  try{localStorage.setItem(key,b.exportedAt)}catch{/* Optional device hint only */}
 }
 async function backup(){
  setBusy(true);setIssue('');setMessage('')
  try{download(await operations.readBackup(uid));setMessage('สร้างไฟล์สำรองแล้ว กรุณาตรวจไฟล์ในเครื่อง')}
  catch(e){setIssue(dataError(e))}finally{setBusy(false)}
 }
 function open(next:Mode){setIssue('');setMessage('');setMode(next)}
 return <section className="panel data-center data-stack">
  <div className="section-heading"><span className="metric-icon"><Database size={20}/></span><h2 tabIndex={-1} id="data-tools">จัดการข้อมูล</h2></div>
  <div className="data-options">
   <section className="data-option">
    <h3><ShieldCheck size={21}/>ข้อมูลทั้งระบบ <span>JSON</span></h3>
    <p>เก็บรายการ แผน หนี้ ทริป และการตั้งค่าทั้งหมดไว้ในไฟล์เดียว</p>
    <p className="small muted">{last?'สร้างไฟล์ล่าสุดบนเครื่องนี้ · '+localTime(last):'ยังไม่มีประวัติสร้างไฟล์บนเครื่องนี้'}</p>
    <div><button type="button" className="button primary" disabled={busy} onClick={()=>void backup()}><Download size={16}/>{busy?'กำลังสำรอง…':'สำรอง JSON'}</button>
     <button type="button" className="button" disabled={busy} onClick={()=>open('restore')}><Upload size={16}/>กู้คืน JSON</button></div>
   </section>
   <section className="data-option csv">
    <h3><FileSpreadsheet size={21}/>รายการรับจ่าย <span>CSV</span></h3>
    <p>ใช้กับ Excel หรือนำเข้ารายรับรายจ่ายทั่วไป ใช้ JSON เมื่อต้องการกู้คืนแผนและหนี้</p>
    <div><button className="button" type="button" disabled={busy} onClick={()=>open('import')}><Upload size={16}/>นำเข้า CSV</button>
     <button className="button" type="button" disabled={busy} onClick={()=>{setMessage('');setIssue('');setMonth(currentMonth());setExporting(true)}}><Download size={16}/>ส่งออก CSV</button>
     <button className="button data-existing" type="button" disabled={busy} onClick={()=>open('update')}><Upload size={16}/>อัปเดตยอดจาก CSV</button>
     <button className="button data-existing danger" type="button" disabled={busy} onClick={()=>open('delete')}><Trash2 size={16}/>ลบรายการจาก CSV</button></div>
   </section>
  </div>
  <p className="small muted">ไฟล์มีข้อมูลการเงินส่วนตัว ควรเก็บไว้ในที่ปลอดภัย</p>
  {message&&<p role="status" className="success-text">{message}</p>}
  {issue&&<p role="alert" className="error-text">{issue}</p>}
  {mode&&<DataDialog uid={uid} workspace={workspace} operations={operations} mode={mode} download={download} onClose={()=>setMode(null)} onDone={setMessage}/>}
  {exporting&&<Editor title="ส่งออกรายการ CSV" saveLabel="ดาวน์โหลด CSV" onClose={()=>setExporting(false)} onSave={async()=>{
   const entries=sortEntries(await operations.loadMonth(uid,month))
   if(!entries.length)throw Error('เดือนนี้ไม่มีรายการ กรุณาเลือกเดือนอื่น')
   const error=downloadTransactionsCsv(entries,workspace,month)
   if(error)throw Error(error)
   setMessage('ส่งออก CSV แล้ว '+entries.length+' รายการ')
  }}>
   <div className="data-stack"><DatePicker label="เดือนที่ส่งออก" mode="month" value={month} onChange={setMonth}/>
    <p className="small muted">ไฟล์รวมรายการทั้งเดือน หากต้องการเลือกช่วงวันหรือทริป ให้ส่งออกจากหน้ารายการรับจ่าย</p></div>
  </Editor>}
 </section>
}
