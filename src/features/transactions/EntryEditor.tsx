import { MonthlyIncomeEditor } from './MonthlyIncomeEditor'
import { PayLaterEditor } from './PayLaterEditor'
import { useId, useMemo, useState } from 'react'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday, dateLabel, monthLabel } from '../../lib/dates'
import { minorInput, money, parseMinor } from '../../lib/money'
import { tripLabel } from '../settings/schema'
import { defaultTransferId, orderedEntryTrips, initialEntryDraft, draftAfterTypeChange, draftAfterTreatmentChange } from './entryPresentation'
import type { Workspace } from '../settings/schema'
import { cardCycle, makeFields, repeatChoices, repeatDraft, suggestCategory } from './domain'
import type { Entry, EntryFields, EntryDraft } from './domain'
import type { EntryChange } from './repository'
import type { PlanningData, Scenario } from '../planning/domain'
import type { OriginCommand, PayLaterRow } from '../planning/repository'
import { OriginFields } from '../planning/OriginEditor'
import { originFromScenario, emptyOriginForm, normalizeOriginForm, normalizedTerms } from '../planning/originForm'
import type { OriginFormState } from '../planning/originForm'
import { buildOriginCommand } from '../planning/origin'

type Channel='cash'|'credit'|'paylater'
type CreditMode='full'|'installment'|'advance'

export function EntryEditor({workspace,history,original,type,lastExpenseTripId,planning,convertScenario,onClose,save,saveMany,saveOrigin,savePayLater,loadHistory,historyLoading,historyMessage}:{workspace:Workspace;history:Entry[];original?:Entry;type:Entry['type'];lastExpenseTripId:string|null;planning?:PlanningData;convertScenario?:Scenario;onClose:()=>void;saveMany:(rows:EntryFields[])=>Promise<void>;save:(change:EntryChange)=>Promise<void>;saveOrigin?:(command:OriginCommand)=>Promise<void>;savePayLater?:(methodId:string,rows:PayLaterRow[])=>Promise<void>;loadHistory:()=>void;historyLoading:boolean;historyMessage:string}){
  const [monthly,setMonthly]=useState(false)
  const [id]=useState(()=>original?.id??(convertScenario?'buy-'+convertScenario.id:crypto.randomUUID()))
  const [originIds]=useState(()=>({planId:convertScenario?'plan-'+convertScenario.id:crypto.randomUUID(),downPaymentId:convertScenario?'down-'+convertScenario.id:crypto.randomUUID(),feePaymentId:convertScenario?'fee-'+convertScenario.id:crypto.randomUUID()}))
  const amountHint=useId()
  const [amountTouched,setAmountTouched]=useState(false)
  const [draft,setDraft]=useState<EntryDraft>(()=>{
    const base=initialEntryDraft(workspace,type,original,bangkokToday(),lastExpenseTripId)
    if(!convertScenario||original)return base
    return {...base,status:String(convertScenario.payload.date??base.date)>bangkokToday()?'pending':'settled',title:convertScenario.name,amountMinor:Number(convertScenario.payload.amount??convertScenario.payload.amountMinor??0),categoryId:type==='income'?workspace.categories.items.find(c=>c.type==='income'&&!c.archived&&c.id===convertScenario.payload.categoryId)?.id??workspace.categories.items.find(c=>c.purpose==='extra'&&!c.archived)?.id??'':String(convertScenario.payload.categoryId??base.categoryId),date:String(convertScenario.payload.date??base.date)}
  })
  const [amount,setAmount]=useState(original?minorInput(original.amountMinor):convertScenario?minorInput(Number(convertScenario.payload.amount??convertScenario.payload.amountMinor??0)):'')
  const [channel,setChannel]=useState<Channel>(original?.treatment==='cardPurchase'||convertScenario?.kind==='installment'||convertScenario?.kind==='cashAdvance'?'credit':convertScenario?.kind==='paylater'?'paylater':'cash')
  const [creditMode,setCreditMode]=useState<CreditMode>(convertScenario?.kind==='cashAdvance'?'advance':convertScenario?.kind==='installment'?'installment':'full')
  const [origin,setOrigin]=useState<OriginFormState>(()=>convertScenario?originFromScenario(convertScenario):emptyOriginForm('installmentPurchase'))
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
    if(convertScenario)return
    if(next===draft.type)return
    setChannel('cash');setCreditMode('full')
    const changes=draftAfterTypeChange(next,draft,defaultMethod)
    if(!original&&next==='expense')changes.tripId=trips.find(trip=>trip.id===lastExpenseTripId)?.id??null
    patch(changes)
  }
  function changeDate(date:string){if(date>today)setChannel('cash');patch({date,...(date>today?{status:'pending',treatment:'ordinary',paymentMethodId:workspace.methods.items.find(m=>m.id===draft.paymentMethodId)?.kind==='credit'?null:draft.paymentMethodId}: {})})}
  function changeStatus(status:Entry['status']){if(status==='pending')setChannel('cash');patch({status,...(status==='pending'?{treatment:'ordinary',paymentMethodId:workspace.methods.items.find(m=>m.id===draft.paymentMethodId)?.kind==='credit'?null:draft.paymentMethodId}:{})})}
  const children=category?.children.filter(c=>!c.archived||c.id===original?.subcategoryId&&category.id===original?.categoryId)??[]
  const extras=[
    children.find(c=>c.id===draft.subcategoryId)?.name,
    trips.find(t=>t.id===draft.tripId)?.name,
    draft.note.trim()?'มีหมายเหตุ':'',
  ].filter(Boolean).join(' · ')
  const income=draft.type==='income'
  function switchMode(next:Channel,mode:CreditMode='full'){
    if(next===channel&&(next!=='credit'||mode===creditMode))return
    const fromOrigin=channel==='credit'&&creditMode!=='full'
    const common=fromOrigin?{title:origin.title,date:origin.date,categoryId:origin.categoryId,
      subcategoryId:origin.subcategoryId||null,note:origin.note,tripId:origin.tripId||null}:draft
    const nextAmount=fromOrigin?origin.amount:amount
    const cardId=fromOrigin?origin.methodId:draft.treatment==='cardPurchase'?draft.paymentMethodId:null
    if(next==='credit'&&mode!=='full'){
      setOrigin({...emptyOriginForm(mode==='advance'?'cashAdvance':'installmentPurchase',cardId??''),
        title:common.title,amount:nextAmount,date:common.date,categoryId:common.categoryId,
        subcategoryId:common.subcategoryId??'',note:common.note,tripId:common.tripId??''})
    }
    setAmount(nextAmount)
    patch({...common,...draftAfterTreatmentChange(next==='credit'?'cardPurchase':'ordinary',draft,defaultMethod),
      ...(next==='credit'?{paymentMethodId:cardId||null,status:'settled' as const}:{})})
    setChannel(next)
    setCreditMode(mode)
  }
  if(monthly)return <MonthlyIncomeEditor workspace={workspace} draft={draft} initialAmount={amount} onSingle={()=>setMonthly(false)} onClose={onClose} save={saveMany}/>
  if(!original&&!income&&channel==='paylater'&&planning&&savePayLater)return <PayLaterEditor workspace={workspace} data={planning} onClose={onClose} save={savePayLater}/>
  const originKind=creditMode==='advance'?'cashAdvance':'installmentPurchase'
  if(!income&&channel==='credit'&&creditMode!=='full'&&saveOrigin)return <Editor title={creditMode==='advance'?'ถอนเงินผ่อน':'ผ่อนสินค้า'} onClose={onClose} onSave={async()=>{
    const form={...origin,amount:origin.amount||amount,title:origin.title||draft.title,categoryId:origin.categoryId||draft.categoryId,date:origin.date||draft.date}
    if(!workspace.categories.items.some(c=>c.id===form.categoryId&&c.type==='expense'&&!c.archived))throw Error('กรุณาเลือกหมวดหมู่ที่ใช้งานได้')
    const normalized=normalizeOriginForm(form,originKind)
    const receive=workspace.methods.items.find(m=>m.id===(form.receiveMethodId||defaultMethod)&&!m.archived&&['cash','bank','debit'].includes(m.kind))
    await saveOrigin({source:original,...buildOriginCommand({kind:originKind,title:form.title,date:form.date,amountMinor:normalized.purchaseMinor,categoryId:form.categoryId,subcategoryId:form.subcategoryId||null,methodId:form.methodId||null,receiveMethodId:form.receiveMethodId||receive?.id||null,tripId:form.tripId||null,note:form.note,downMinor:normalized.downMinor,downPaid:form.downPaid,schedule:normalized.schedule,feeSettlement:normalized.feeSettlement,explicitFeeMinor:normalized.explicitFeeMinor,feeIncludedInConfirmed:normalized.feeIncludedInConfirmed,terms:{...normalizedTerms(normalized),...(form.estimated?{confidence:'estimated' as const}:{})},purchaseId:id,planId:originIds.planId,downPaymentId:originIds.downPaymentId,feePaymentId:originIds.feePaymentId},workspace)})
  }}>
    <div className="form-grid entry-form">
      {original?<p className="notice full">แปลงรายการเดิม {money(original.amountMinor)} เป็นผ่อนสินค้า โดยแทนยอดเดิมและสร้างแผนใหม่</p>:<>
      <div className="entry-type full" role="group" aria-label="ประเภทรายการ">{(['income','expense'] as const).map(value=><button key={value} type="button" className={'button '+(draft.type===value?'primary':'')} aria-pressed={draft.type===value} disabled={!!convertScenario} onClick={()=>changeType(value)}>{value==='income'?'รายรับ':'รายจ่าย'}</button>)}</div>
      {!convertScenario&&<div className="period-presets full" role="group" aria-label="วิธีใช้เงิน">{([['cash','เงินสด / โอน / เดบิต'],['credit','บัตรเครดิต'],['paylater','Pay Later']] as const).map(([value,label])=><button key={value} type="button" className="button" disabled={value==='credit'&&(future||draft.status==='pending')||value==='paylater'&&!planning} aria-pressed={channel===value} onClick={()=>switchMode(value)}>{label}</button>)}</div>}
      <div className="period-presets full" role="group" aria-label="รูปแบบบัตรเครดิต">{([['full','ซื้อเต็มจำนวน'],['installment','ผ่อนสินค้า'],['advance','ถอนเงินผ่อน']] as const).map(([value,label])=><button key={value} type="button" className="button" aria-pressed={creditMode===value} disabled={!!convertScenario} onClick={()=>switchMode('credit',value)}>{label}</button>)}</div>
      </>}
      <OriginFields workspace={workspace} kind={originKind} form={origin} onChange={patch=>setOrigin(old=>({...old,...patch}))}/>
    </div>
  </Editor>
  return <Editor title={original?'แก้ไขรายการ':'เพิ่มรายการ'} onClose={onClose} onSave={async()=>{await save({id,fields:makeFields({...draft,amountMinor:parseMinor(amount)},workspace,original),original})}}>
    <div className="form-grid entry-form">
      <div className="entry-type full" role="group" aria-label="ประเภทรายการ">{(['income','expense'] as const).map(value=><button key={value} type="button" className={'button '+(draft.type===value?'primary':'')} disabled={!!convertScenario||!!original?.replacesIncome&&value==='expense'} aria-pressed={draft.type===value} onClick={()=>changeType(value)}>{value==='income'?'รายรับ':'รายจ่าย'}</button>)}</div>
      {!original&&!income&&!convertScenario&&<div className="period-presets full" role="group" aria-label="วิธีใช้เงิน">{([['cash','เงินสด / โอน / เดบิต'],['credit','บัตรเครดิต'],['paylater','Pay Later']] as const).map(([value,label])=><button key={value} type="button" className="button" disabled={value==='credit'&&(future||draft.status==='pending')||value==='paylater'&&!planning} aria-pressed={channel===value} onClick={()=>switchMode(value)}>{label}</button>)}</div>}
      {!original&&!income&&channel==='credit'&&<div className="period-presets full" role="group" aria-label="รูปแบบบัตรเครดิต">{([['full','ซื้อเต็มจำนวน'],['installment','ผ่อนสินค้า'],['advance','ถอนเงินผ่อน']] as const).map(([value,label])=><button key={value} type="button" className="button" aria-pressed={creditMode===value} disabled={!!convertScenario} onClick={()=>switchMode('credit',value)}>{label}</button>)}</div>}
      {income&&!original&&!convertScenario&&draft.treatment==='ordinary'&&<div className="period-presets full"><button type="button" className="button" aria-pressed="true">ครั้งเดียว</button><button type="button" className="button" aria-pressed="false" onClick={()=>setMonthly(true)}>หลายเดือน</button></div>}
      {original?.replacesIncome&&<p className="notice full">รายการนี้แทน{original.replacesIncome==='salary'?'เงินเดือน':'รายได้ประจำอื่น'}ตามแผนของเดือน {original.month} · เมื่อลบจะกลับไปใช้ยอดตามแผน</p>}
      {original?.type==='expense'&&original.status==='settled'&&!income&&saveOrigin&&<button type="button" className="button full" onClick={()=>switchMode('credit','installment')}>เปลี่ยนเป็นผ่อนสินค้าและสร้างแผนใหม่</button>}
      {!income&&draft.tripId&&<p className="notice full">ทริป {trips.find(t=>t.id===draft.tripId)?.name} <button className="button compact" type="button" onClick={()=>patch({tripId:null})}>เอาทริปออก</button></p>}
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
      {!convertScenario&&(income||original)&&<SearchSelect label={draft.type==='income'?'ประเภทรายรับ':'รูปแบบการจ่าย'} searchable={false} value={draft.treatment}
        onChange={treatment=>patch(draftAfterTreatmentChange(treatment as Entry['treatment'],draft,defaultMethod))}
        options={[{value:'ordinary',label:'ทั่วไป'},draft.type==='income'
          ?{value:'loanProceeds',label:'เงินกู้ที่ได้รับ',disabled:!!original?.replacesIncome||draft.status==='pending'}
          :{value:'cardPurchase',label:'ซื้อผ่านบัตรเครดิต',disabled:draft.status==='pending'}]}/>}
      <SearchSelect label={draft.treatment==='cardPurchase'?'บัตรเครดิต':'วิธีชำระ (ไม่บังคับ)'} required={draft.treatment==='cardPurchase'} value={draft.paymentMethodId??''} options={[...(draft.treatment==='cardPurchase'?[]:[{value:'',label:'ไม่ระบุ'}]),...methods.map(m=>({value:m.id,label:m.name+(m.archived?' (เก็บถาวร)':''),search:m.provider}))]} onChange={value=>patch({paymentMethodId:value||null})}/>
      {cycle&&<p className="full notice">ยอดซื้อ {(()=>{try{return money(parseMinor(amount))}catch{return '—'}})()} · รอบบิล {monthLabel(cardCycle(draft.date,card!).billingMonth)} · ครบกำหนด {dateLabel(cycle.cardDue)} · วันนี้ยังไม่มีเงินออกจากบัญชี</p>}
      {future&&<p className="full small muted">วันที่ในอนาคตจะบันทึกเป็น “{income?'รอรับ':'รอจ่าย'}”</p>}
      {!convertScenario&&!original&&<details className="full subsection repeat-section"><summary>ใช้รายการล่าสุด</summary><SearchSelect label="ใช้รายการล่าสุด" value="" options={repeats.map(e=>({value:e.id,label:e.title+' · '+money(e.amountMinor)}))} onChange={id=>{const entry=repeats.find(e=>e.id===id);if(entry){const next=repeatDraft(entry,workspace);setChannel(next.treatment==='cardPurchase'?'credit':'cash');setCreditMode('full');setDraft({...next,tripId:draft.tripId});setAmount(minorInput(next.amountMinor))}}} placeholder="เลือกรายการเดิม (ไม่บังคับ)" disabled={!repeats.length}/><div className="repeat-help"><span className="small muted">กรอกข้อมูลเดิมให้ ไม่บันทึกอัตโนมัติ</span><button className="button ghost compact" type="button" disabled={historyLoading} onClick={loadHistory}>ประวัติเดือนก่อน</button></div>{historyMessage&&<p className="small error-text" role="status">{historyMessage}</p>}</details>}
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
