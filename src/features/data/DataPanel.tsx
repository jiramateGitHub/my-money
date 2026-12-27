import { useState } from 'react'
import { Database,Download,Upload } from 'lucide-react'
import { Editor } from '../../components/Editor'
import { SearchSelect } from '../../components/SearchSelect'
import { queryClient } from '../../lib/queryClient'
import { dataError } from '../../lib/errors'
import { money } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import { backupFile,maxDataBytes,parseBackup,tripRows,previewImport,suggestedMapping,withImportedTrips } from './domain'
import type { Backup,ImportRow,SourceRow } from './domain'
import { readBackup,restorePreview,restoreBackup,importRows } from './repository'
function download(b:Backup){
 const url=URL.createObjectURL(backupFile(b)),a=document.createElement('a')
 a.href=url;a.download='my-money-'+b.exportedAt.slice(0,10)+'.backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function fileText(file:File){if(file.size>maxDataBytes)throw Error('ไฟล์ต้องไม่เกิน 20 MB');return file.text()}
function DataDialog({uid,workspace,mode,onClose,onDone}:{uid:string;workspace:Workspace;mode:'import'|'restore';onClose:()=>void;onDone:(s:string)=>void}){
 const [rows,setRows]=useState<SourceRow[]>([]),[mapping,setMapping]=useState<Record<string,string>>({})
 const [preview,setPreview]=useState<ImportRow[]|null>(null),[excluded,setExcluded]=useState<number[]>([])
 const [source,setSource]=useState<Backup|null>(null),[backup,setBackup]=useState<Backup|null>(null),[count,setCount]=useState(0)
 const [saved,setSaved]=useState(false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[progress,setProgress]=useState(''),[showAll,setShowAll]=useState(false)
 const categories=workspace.categories.items.filter(c=>c.type==='expense'&&!c.archived&&c.purpose!=='credit')
 const names=[...new Set(rows.map(r=>r.category))]
 const selected=preview?.filter(r=>r.fields&&!excluded.includes(r.source.row))??[]
 const pending=selected.filter(r=>r.fields?.status==='pending')
 function reset(){setPreview(null);setSaved(false);setConfirmed(false);setBackup(null);setExcluded([]);setShowAll(false);setSource(null)}
 async function choose(file:File){
  setBusy(true);setIssue('');reset();setRows([]);setMapping({})
  try{
   const text=await fileText(file)
   if(mode==='restore'){const next=parseBackup(text),old=await readBackup(uid);setCount(restorePreview(next,old).length);setBackup(old);setSource(next)}
   else{const data=tripRows(text);withImportedTrips(workspace,data);if(!data.length||data.length>5000)throw Error('รองรับ 1–5,000 แถวต่อไฟล์');setRows(data);setMapping(suggestedMapping(data,workspace))}
  }catch(e){setIssue(dataError(e))}finally{setBusy(false)}
 }
 async function prepare(){
  setBusy(true);setIssue('');reset()
  try{const old=await readBackup(uid);setBackup(old);setPreview(await previewImport(rows,mapping,old.workspace,old.transactions))}catch(e){setIssue(dataError(e))}finally{setBusy(false)}
 }
 return <Editor title={mode==='import'?'นำเข้ารายการจาก CSV':'กู้คืนข้อมูลสำรอง'} description={mode==='import'?'เลือกไฟล์ CSV แบบ UTF-8 ที่มีหัวตารางรายการรับจ่าย':'ไม่เขียนทับข้อมูลที่ต่างกัน ไม่ลบข้อมูลเดิม'} onClose={()=>{if(!busy)onClose()}} saveLabel={mode==='import'?'ยืนยันนำเข้า':'ยืนยันกู้คืน'} onSave={async()=>{
  if(busy||!backup||!saved||!confirmed||mode==='import'&&!selected.length||mode==='restore'&&!source)throw Error('ตรวจตัวอย่าง ดาวน์โหลดสำรอง และยืนยันก่อน')
  try{const update=(d:number,t:number)=>setProgress(d+'/'+t)
   const n=mode==='import'?await importRows(uid,selected,backup.workspace,update):await restoreBackup(uid,source!,update)
   onDone((mode==='import'?'นำเข้า':'กู้คืน')+'สำเร็จ '+n+(mode==='import'?' รายการ':' เอกสาร'))
  }finally{await queryClient.invalidateQueries({queryKey:['uid',uid],refetchType:'active'})}
 }}>
 <div className="form-stack">
 <p className="small muted">{mode==='import'?'เฉพาะรายจ่ายทั่วไป ไม่สร้างแผนหรือใบแจ้งยอด ข้ามยอดซื้อบัตร หนี้ และรายการกำกวม':'พื้นที่ใหม่หรือไฟล์ชุดเดิมเท่านั้น ปิดแท็บอื่น หากขัดข้องให้กู้คืนไฟล์เดิมต่อก่อนใช้งาน'}</p>
 <label className="field">เลือกไฟล์<input type="file" accept={mode==='import'?'.csv,text/csv':'.json,application/json'} disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void choose(f)}}/></label>
 {rows.length>0&&<><h3>จับคู่หมวดหมู่ ({rows.length} แถว)</h3><p className="small muted">เลือกชื่อหมวดที่ตรงกันให้อัตโนมัติ กรุณาตรวจ Mapping ก่อนนำเข้า</p>{names.map(name=><SearchSelect key={name} label={name||'ไม่ระบุหมวด'} value={mapping[name]??''} disabled={busy||/บัตรเครดิต|สินเชื่อ|ผ่อน|หนี้/i.test(name)} options={[{value:'',label:'ข้าม / ยังไม่ทราบ'},...categories.map(c=>({value:c.id,label:c.name}))]} onChange={id=>{reset();setMapping(old=>({...old,[name]:id}))}}/>)}<button type="button" className="button" disabled={busy||!Object.values(mapping).some(Boolean)} onClick={()=>void prepare()}>ตรวจตัวอย่างและรายการซ้ำ</button></>}
 {busy&&<p role="status">กำลังตรวจข้อมูล…</p>}{issue&&<p role="alert" className="error-text">{issue}</p>}
 {preview&&<><div className="suggestion"><div><strong>{selected.length} รายการพร้อมนำเข้า</strong><p className="small">ข้าม / ไม่เลือก {preview.length-selected.length} แถว · รวม {money(selected.reduce((a,r)=>a+(r.fields?.amountMinor??0),0))}</p></div></div><p className="small muted">เสร็จสิ้น {selected.length-pending.length} รายการ · รอดำเนินการ {pending.length} รายการ ({money(pending.reduce((a,r)=>a+(r.fields?.amountMinor??0),0))})</p><p className="small muted">ทริปใหม่ของรายการที่เลือกจะถูกสร้างอัตโนมัติด้วยรหัสต้นทาง · ตรวจทุกแถวก่อนยืนยัน รายการที่อาจซ้ำหรือไม่ชัดเจนจะข้าม (รวมรายการที่เคยลบ) ยกเว้นแถวที่ระบุให้ตรวจแยกรายการและมีรหัสต้นทางต่างกัน</p>
 <div className="schedule-scroll" tabIndex={0} role="region" aria-label="ตัวอย่างนำเข้า"><table><thead><tr><th>แถว</th><th>รายการ / ทริป</th><th>ยอด</th><th>ผลตรวจ</th></tr></thead><tbody>{(showAll?preview:preview.slice(0,20)).map(r=><tr key={r.source.row}><td>{r.source.row}</td><td>{r.source.title}<p className="small muted">{r.fields?.date??r.source.date}{r.source.tripName?' · '+r.source.tripName:''}</p></td><td>{r.fields?money(r.fields.amountMinor):r.source.amount}</td><td>{r.fields?<label className="checkline"><input type="checkbox" aria-label={'นำเข้าแถว '+r.source.row} checked={!excluded.includes(r.source.row)} onChange={e=>{setConfirmed(false);setExcluded(old=>e.target.checked?old.filter(n=>n!==r.source.row):[...old,r.source.row])}}/>นำเข้า</label>:r.issue}{r.warning&&<p className="small muted">{r.warning}</p>}</td></tr>)}</tbody></table></div>
 {preview.length>20&&<button type="button" className="button compact" onClick={()=>setShowAll(v=>!v)}>{showAll?'ย่อรายการ':'ดูครบทุกแถว'}</button>}</>}
 {source&&<dl className="summary-list"><div><dt>รายการในไฟล์ (รวมลบ)</dt><dd>{source.transactions.length}</dd></div><div><dt>แผน / ใบแจ้งยอด</dt><dd>{source.planning.plans.length} / {source.planning.statements.length}</dd></div><div><dt>เอกสารที่จะเพิ่ม / ตั้งค่าเริ่มต้น</dt><dd>{count}</dd></div></dl>}
 {backup&&(preview||source)&&<><button type="button" className="button" onClick={()=>{try{download(backup);setSaved(true);setIssue('')}catch(e){setSaved(false);setIssue(dataError(e))}}}><Download size={16}/>ดาวน์โหลดข้อมูลสำรองปัจจุบัน</button><label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{mode==='import'?'ปิดแท็บอื่นแล้ว ตรวจว่าไฟล์สำรองดาวน์โหลดสำเร็จ รายการที่เลือกเป็นเงินจ่ายจริง/รอจ่ายทั่วไป ไม่ซ้ำกับแผน และแถวที่มีคำเตือนเป็นคนละรายการ':'ตรวจไฟล์และดาวน์โหลดสำรองเรียบร้อย ปิดแท็บอื่นแล้ว'}</label></>}
 {progress&&<p role="status">ดำเนินการ {progress} · หากขัดข้องใช้ไฟล์เดิมต่อก่อนใช้งาน</p>}
 </div></Editor>
}
export default function DataPanel({uid,workspace}:{uid:string;workspace:Workspace}){
 const [mode,setMode]=useState<'import'|'restore'|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[issue,setIssue]=useState('')
 async function backup(){setBusy(true);setIssue('');setMessage('');try{download(await readBackup(uid));setMessage('สร้างไฟล์สำรองแล้ว ตรวจไฟล์ในเครื่องก่อนใช้งาน')}catch(e){setIssue(dataError(e))}finally{setBusy(false)}}
 return <section className="panel"><div className="section-heading"><span className="metric-icon"><Database size={20}/></span><div><h2 tabIndex={-1} id="data-tools">จัดการข้อมูล</h2><p className="small muted">นำเข้าและสำรองข้อมูลในเครื่อง</p></div></div><p className="small muted">ไฟล์มีข้อมูลส่วนตัว ไม่ควรส่งขึ้น GitHub ปิดแท็บอื่นก่อนสำรองหรือกู้คืน</p><div className="data-actions"><button type="button" className="button" disabled={busy} onClick={()=>void backup()}><Download size={16}/>{busy?'กำลังโหลด…':'สำรอง JSON'}</button><button type="button" className="button" disabled={busy} onClick={()=>setMode('import')}><Upload size={16}/>นำเข้า CSV</button><button type="button" className="button" disabled={busy} onClick={()=>setMode('restore')}>กู้คืน JSON</button></div>{message&&<p role="status" className="success-text">{message}</p>}{issue&&<p role="alert" className="error-text">{issue}</p>}{mode&&<DataDialog uid={uid} workspace={workspace} mode={mode} onClose={()=>setMode(null)} onDone={setMessage}/>}</section>
}
