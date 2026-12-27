import { useRef,useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday,dateLabel } from '../../lib/dates'
import { minorInput,money,parseMinor } from '../../lib/money'
import { dataError } from '../../lib/errors'
import { loadMonth,transactionsKey } from '../transactions/repository'
import type { Entry } from '../transactions/domain'
import { sumMinor } from '../transactions/domain'
import type { Workspace } from '../settings/schema'
import { matchingEntries } from './domain'
import type { Occurrence } from './domain'
import type { PlanningCommand } from './repository'
export function OverduePaymentEditor({events,estimateCount,workspace,save,onClose}:{events:Occurrence[];estimateCount:number;workspace:Workspace;save:(c:PlanningCommand)=>Promise<void>;onClose:()=>void}){
 const [payments]=useState(()=>events.map(e=>({eventId:e.id,id:crypto.randomUUID(),amount:e.cashRemaining})))
 const [date,setDate]=useState(bangkokToday)
 const [method,setMethod]=useState('')
 const total=sumMinor(payments.map(p=>p.amount))
 return <Editor title="ชำระทั้งหมด" description={payments.length+' รายการ · '+money(total)} onClose={onClose} saveLabel="ยืนยันชำระทั้งหมด" onSave={()=>save({kind:'payOverdue',payments,date,methodId:method||null})}>
  <div className="form-grid">
   <DatePicker label="วันที่ชำระจริง" value={date} onChange={setDate}/>
   <SearchSelect label="วิธีชำระเงินจริง" value={method} options={[{value:'',label:'ไม่ระบุ'},...workspace.methods.items.filter(m=>m.kind!=='credit'&&!m.archived).map(m=>({value:m.id,label:m.name}))]} onChange={setMethod}/>
   {estimateCount>0&&<p className="small muted full">มี {estimateCount} รายการที่ต้องยืนยันใบแจ้งยอดก่อนชำระ</p>}
  </div>
 </Editor>
}

export function PaymentEditor({uid,event,workspace,edit,initialEntry,plannedAmount,save,onClose}:{uid:string;event:Occurrence;workspace:Workspace;edit?:Entry;initialEntry?:Entry;plannedAmount?:number;save:(c:PlanningCommand)=>Promise<void>;onClose:()=>void}){
 const id=useRef(crypto.randomUUID())
 const [date,setDate]=useState(edit?.date??initialEntry?.date??bangkokToday())
 const [amount,setAmount]=useState(minorInput(edit?.amountMinor??initialEntry?.amountMinor??plannedAmount??event.remaining))
 const [method,setMethod]=useState(edit?.paymentMethodId??initialEntry?.paymentMethodId??event.pendingEntry?.paymentMethodId??'')
 const [useExisting,setUseExisting]=useState(Boolean(initialEntry))
 const [existing,setExisting]=useState<Entry|undefined>(initialEntry)
 const [finalize,setFinalize]=useState(false)
 const [month,setMonth]=useState(initialEntry?.month??date.slice(0,7))
 const history=useQuery({queryKey:transactionsKey(uid,month),queryFn:({signal})=>loadMonth(uid,month,signal),enabled:useExisting&&!edit&&!event.pendingEntry})
 const choices=matchingEntries(event,history.data??[])
 function pick(value:string){const e=choices.find(e=>e.id===value);setExisting(e);if(e){setAmount(minorInput(e.amountMinor));setDate(e.date);setMethod(e.paymentMethodId??'')}}
 return <Editor title={edit?'แก้ไขยอดชำระ':event.type==='income'?'ยืนยันรับเงิน':'ยืนยันชำระ'} description={event.name+' · คงเหลือ '+money(event.remaining)} onClose={onClose} onSave={async()=>{
  if(useExisting&&!existing)throw Error('เลือกรายการเดิมก่อน')
  await save({kind:'payment',eventId:event.id,id:id.current,amount:parseMinor(amount),date,methodId:method||null,edit,existing:useExisting?existing:undefined,finalize})
 }}>
 <div className="form-grid">
 {!edit&&!event.pendingEntry&&<label className="checkline full"><input type="checkbox" checked={useExisting} onChange={e=>{setUseExisting(e.target.checked);setExisting(undefined)}}/>เชื่อมกับรายการที่บันทึกไว้แล้ว</label>}
 {useExisting&&<div className="full form-stack"><DatePicker label="เดือนของรายการเดิม" mode="month" value={month} onChange={m=>{setMonth(m);setExisting(undefined)}}/>{history.isPending?<p className="small muted">กำลังโหลดรายการ…</p>:history.isError?<p className="error-text">{dataError(history.error)} <button type="button" className="button compact" onClick={()=>void history.refetch()}>ลองใหม่</button></p>:<SearchSelect label="รายการเดิม" value={existing?.id??''} options={choices.map(e=>({value:e.id,label:e.title+' · '+money(e.amountMinor)+' · '+dateLabel(e.date)}))} onChange={pick}/>}<p className="small muted">รายการเดิมจะถูกเชื่อม ไม่สร้างยอดเงินออกซ้ำ</p></div>}
 <DatePicker label="วันที่ชำระจริง" value={date} disabled={Boolean(useExisting&&existing?.status==='settled')} onChange={setDate}/>
 <label className="field">ยอดชำระ (บาท)<input required inputMode="decimal" value={amount} readOnly={Boolean(useExisting&&existing)} onChange={e=>setAmount(e.target.value)}/></label>
 <div className="full"><SearchSelect label="วิธีชำระเงินจริง" value={method??''} disabled={Boolean(useExisting&&existing?.status==='settled')} options={[{value:'',label:'ไม่ระบุ'},...workspace.methods.items.filter(m=>m.kind!=='credit'&&(!m.archived||m.id===edit?.paymentMethodId)).map(m=>({value:m.id,label:m.name}))]} onChange={setMethod}/></div>
 {event.estimated&&['recurring','once','other','income'].includes(event.kind)&&<label className="checkline full"><input type="checkbox" checked={finalize} onChange={e=>setFinalize(e.target.checked)}/>ยืนยันยอดบิลจริง (ถือว่าชำระครบตามยอดใหม่)</label>}
 <p className="small muted full">จ่ายบางส่วนได้ ยอดคงเหลือจะคำนวณใหม่จากรายการเงินจริง</p>
 </div></Editor>
}
export function AdjustEditor({event,save,onClose}:{event:Occurrence;save:(c:PlanningCommand)=>Promise<void>;onClose:()=>void}){
 const [due,setDue]=useState(event.due)
 const [amount,setAmount]=useState(minorInput(event.amount))
 const [finalize,setFinalize]=useState(false)
 return <Editor title="ปรับกำหนดจ่าย" description="วันครบกำหนดเดิมยังคงอยู่ ไม่สร้างรายการชำระจริง" onClose={onClose} onSave={()=>save({kind:'adjust',eventId:event.id,due:due===event.date?null:due,amount:finalize?parseMinor(amount):null})}><div className="form-grid"><p className="full small muted">กำหนดเดิม {dateLabel(event.date)}</p><div className="full"><DatePicker label="วันที่เตรียมเงิน" value={due} onChange={setDue}/></div>{event.estimated&&['recurring','once','other','income'].includes(event.kind)&&<><label className="checkline full"><input type="checkbox" checked={finalize} onChange={e=>setFinalize(e.target.checked)}/>ปรับเป็นยอดจริง</label>{finalize&&<label className="field full">ยอดจริง (บาท)<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>}</>}</div></Editor>
}
