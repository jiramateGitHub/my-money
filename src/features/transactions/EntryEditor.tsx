import { MonthlyIncomeEditor } from './MonthlyIncomeEditor'
import { useId, useMemo, useState } from 'react'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday, dateLabel } from '../../lib/dates'
import { minorInput, money, parseMinor } from '../../lib/money'
import { tripLabel } from '../settings/schema'
import { defaultTransferId, orderedEntryTrips, initialEntryDraft, draftAfterTypeChange, draftAfterTreatmentChange } from './entryPresentation'
import type { Workspace } from '../settings/schema'
import { cardCycle, makeFields, repeatChoices, repeatDraft, suggestCategory } from './domain'
import type { Entry, EntryFields, EntryDraft } from './domain'
import type { EntryChange } from './repository'

export function EntryEditor({workspace,history,original,type,lastExpenseTripId,onClose,save,saveMany,loadHistory,historyLoading,historyMessage}:{workspace:Workspace;history:Entry[];original?:Entry;type:Entry['type'];lastExpenseTripId:string|null;onClose:()=>void;saveMany:(rows:EntryFields[])=>Promise<void>;save:(change:EntryChange)=>Promise<void>;loadHistory:()=>void;historyLoading:boolean;historyMessage:string}){
  const [monthly,setMonthly]=useState(false)
  const [id]=useState(()=>original?.id??crypto.randomUUID())
  const amountHint=useId()
  const [amountTouched,setAmountTouched]=useState(false)
  const [draft,setDraft]=useState<EntryDraft>(()=>initialEntryDraft(workspace,type,original,bangkokToday(),lastExpenseTripId))
  const [amount,setAmount]=useState(original?minorInput(original.amountMinor):'')
  const today=bangkokToday()
  const defaultMethod=defaultTransferId(workspace)
  const trips=orderedEntryTrips(workspace.trips.items,original?.tripId)
  const patch=(value:Partial<EntryDraft>)=>setDraft(old=>({...old,...value}))
  const categories=workspace.categories.items.filter(c=>c.type===draft.type&&(!c.archived||c.id===original?.categoryId)).sort((a,b)=>a.sortOrder-b.sortOrder)
  const category=categories.find(c=>c.id===draft.categoryId)
  const methods=workspace.methods.items.filter(m=>(!m.archived||m.id===original?.paymentMethodId)&&(draft.treatment==='cardPurchase'?m.kind==='credit':m.kind!=='credit')).sort((a,b)=>a.sortOrder-b.sortOrder)
  const card=methods.find(m=>m.id===draft.paymentMethodId)?.card
  const cycle=card&&draft.treatment==='cardPurchase'?(original?.cardId===draft.paymentMethodId&&original.date===draft.date&&original.cardDue?{cardDue:original.cardDue}:cardCycle(draft.date,card)):null
  const repeats=useMemo(()=>repeatChoices(history,workspace,draft.type),[history,workspace,draft.type])
  const suggestion=useMemo(()=>original?null:suggestCategory(history,workspace,draft.type,draft.title),[original,history,workspace,draft.type,draft.title])
  let amountError=''
  if(amountTouched&&amount){
    try{parseMinor(amount)}catch(error){if(error instanceof Error)amountError=error.message}
  }
  const suggested=workspace.categories.items.find(c=>c.id===suggestion?.categoryId)
  const future=draft.date>today
  function changeType(next:Entry['type']){
    if(next===draft.type)return
    const changes=draftAfterTypeChange(next,draft,defaultMethod)
    if(!original&&next==='expense')changes.tripId=trips.find(trip=>trip.id===lastExpenseTripId)?.id??null
    patch(changes)
  }
  function changeDate(date:string){patch({date,...(date>today?{status:'pending',treatment:'ordinary',paymentMethodId:workspace.methods.items.find(m=>m.id===draft.paymentMethodId)?.kind==='credit'?null:draft.paymentMethodId}: {})})}
  function changeStatus(status:Entry['status']){patch({status,...(status==='pending'?{treatment:'ordinary',paymentMethodId:workspace.methods.items.find(m=>m.id===draft.paymentMethodId)?.kind==='credit'?null:draft.paymentMethodId}:{})})}
  const children=category?.children.filter(c=>!c.archived||c.id===original?.subcategoryId&&category.id===original?.categoryId)??[]
  const extras=[
    children.find(c=>c.id===draft.subcategoryId)?.name,
    trips.find(t=>t.id===draft.tripId)?.name,
    draft.note.trim()?'มีหมายเหตุ':'',
  ].filter(Boolean).join(' · ')
  const income=draft.type==='income'
  if(monthly)return <MonthlyIncomeEditor workspace={workspace} draft={draft} initialAmount={amount} onSingle={()=>setMonthly(false)} onClose={onClose} save={saveMany}/>
  return <Editor title={original?'แก้ไขรายการ':'เพิ่มรายการ'} onClose={onClose} onSave={async()=>{await save({id,fields:makeFields({...draft,amountMinor:parseMinor(amount)},workspace,original),original})}}>
    <div className="form-grid entry-form">
      <div className="entry-type full" role="group" aria-label="ประเภทรายการ">{(['income','expense'] as const).map(value=><button key={value} type="button" className={'button '+(draft.type===value?'primary':'')} disabled={!!original?.replacesIncome&&value==='expense'} aria-pressed={draft.type===value} onClick={()=>changeType(value)}>{value==='income'?'รายรับ':'รายจ่าย'}</button>)}</div>
      {income&&!original&&draft.treatment==='ordinary'&&<div className="period-presets full"><button type="button" className="button" aria-pressed="true">ครั้งเดียว</button><button type="button" className="button" aria-pressed="false" onClick={()=>setMonthly(true)}>หลายเดือน</button></div>}
      {original?.replacesIncome&&<p className="notice full">รายการนี้แทน{original.replacesIncome==='salary'?'เงินเดือน':'รายได้ประจำอื่น'}ตามแผนของเดือน {original.month} · เมื่อลบจะกลับไปใช้ยอดตามแผน</p>}
      <div className="field amount-field full">
        <label htmlFor={amountHint}>จำนวนเงิน (บาท)</label>
        <input id={amountHint} data-initial-focus="" inputMode="decimal" required value={amount} placeholder="0.00"
          aria-invalid={!!amountError} aria-describedby={amountError?amountHint+'-error':undefined}
          onBlur={()=>setAmountTouched(true)} onChange={e=>setAmount(e.target.value)}/>
        {amountError&&<span className="amount-error" id={amountHint+'-error'} role="alert">{amountError}</span>}
      </div>
      <label className="field full">ชื่อรายการ<input required maxLength={120} value={draft.title} onChange={e=>patch({title:e.target.value})} placeholder="เช่น ค่าอาหารกลางวัน"/></label>
      <div className="full"><SearchSelect label="หมวดหมู่" required value={draft.categoryId} options={categories.map(c=>({value:c.id,label:c.icon+' '+c.name+(c.archived?' (เก็บถาวร)':'')}))} onChange={categoryId=>patch({categoryId,subcategoryId:null})}/></div>
      {suggestion&&suggested&&(suggestion.categoryId!==draft.categoryId||suggestion.subcategoryId!==draft.subcategoryId)&&<div className="full suggestion"><div><strong>แนะนำจากประวัติ</strong><p className="small">{suggested.name}{suggestion.subcategoryId?' / '+(suggested.children.find(c=>c.id===suggestion.subcategoryId)?.name??''):''}</p></div><button type="button" className="button compact" onClick={()=>patch(suggestion)}>เลือกใช้</button></div>}
      <DatePicker label="วันที่รายการ" value={draft.date} onChange={changeDate}/>
      <SearchSelect label="สถานะ" searchable={false} value={draft.status} onChange={status=>changeStatus(status as Entry['status'])}
        options={[{value:'settled',label:income?'รับแล้ว':'จ่ายแล้ว',disabled:future},{value:'pending',label:income?'รอรับ':'รอจ่าย'}]}/>
      <SearchSelect label={draft.type==='income'?'ประเภทรายรับ':'รูปแบบการจ่าย'} searchable={false} value={draft.treatment}
        onChange={treatment=>patch(draftAfterTreatmentChange(treatment as Entry['treatment'],draft,defaultMethod))}
        options={[{value:'ordinary',label:'ทั่วไป'},draft.type==='income'
          ?{value:'loanProceeds',label:'เงินกู้ที่ได้รับ',disabled:!!original?.replacesIncome||draft.status==='pending'}
          :{value:'cardPurchase',label:'ซื้อผ่านบัตรเครดิต',disabled:draft.status==='pending'}]}/>
      <SearchSelect label={draft.treatment==='cardPurchase'?'บัตรเครดิต':'วิธีชำระ (ไม่บังคับ)'} required={draft.treatment==='cardPurchase'} value={draft.paymentMethodId??''} options={[...(draft.treatment==='cardPurchase'?[]:[{value:'',label:'ไม่ระบุ'}]),...methods.map(m=>({value:m.id,label:m.name+(m.archived?' (เก็บถาวร)':''),search:m.provider}))]} onChange={value=>patch({paymentMethodId:value||null})}/>
      {cycle&&<p className="full small muted">คาดว่าครบกำหนด {dateLabel(cycle.cardDue)} · ยังไม่นับเป็นเงินออกจริง</p>}
      {future&&<p className="full small muted">วันที่ในอนาคตจะบันทึกเป็น “{income?'รอรับ':'รอจ่าย'}”</p>}
      {!original&&<details className="full subsection repeat-section"><summary>ใช้รายการล่าสุด</summary><SearchSelect label="ใช้รายการล่าสุด" value="" options={repeats.map(e=>({value:e.id,label:e.title+' · '+money(e.amountMinor)}))} onChange={id=>{const entry=repeats.find(e=>e.id===id);if(entry){const next=repeatDraft(entry,workspace);setDraft({...next,tripId:draft.tripId});setAmount(minorInput(next.amountMinor))}}} placeholder="เลือกรายการเดิม (ไม่บังคับ)" disabled={!repeats.length}/><div className="repeat-help"><span className="small muted">กรอกข้อมูลเดิมให้ ไม่บันทึกอัตโนมัติ</span><button className="button ghost compact" type="button" disabled={historyLoading} onClick={loadHistory}>ประวัติเดือนก่อน</button></div>{historyMessage&&<p className="small error-text" role="status">{historyMessage}</p>}</details>}
      <details className="full subsection entry-details" open={Boolean(original?.note)||undefined}>
        <summary>รายละเอียดเพิ่มเติม{extras&&<span className="small muted">{extras}</span>}</summary>
        <div className="form-grid">
          {children.length>0&&<div className={draft.type==='expense'?'entry-option':'full'}><SearchSelect label="หมวดหมู่ย่อย (ไม่บังคับ)" value={draft.subcategoryId??''} options={[{value:'',label:'ไม่ระบุ'},...children.map(c=>({value:c.id,label:c.name+(c.archived?' (เก็บถาวร)':'')}))]} onChange={value=>patch({subcategoryId:value||null})}/></div>}
          {!income&&trips.length>0&&<div className="entry-option"><SearchSelect label="ทริป (ไม่บังคับ)" value={draft.tripId??''} options={[{value:'',label:'ไม่ระบุทริป'},...trips.map(t=>({value:t.id,label:tripLabel(t),search:t.startDate??''}))]} onChange={value=>patch({tripId:value||null})}/></div>}
          <label className="field full">หมายเหตุ<textarea rows={2} maxLength={1000} value={draft.note} onChange={e=>patch({note:e.target.value})}/></label>
        </div>
      </details>
    </div>
  </Editor>
}
