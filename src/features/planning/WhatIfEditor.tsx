import { useState } from 'react'
import { useDiscardMessage } from '../../components/useDiscardMessage'
import { AmountField } from '../../components/AmountField'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday } from '../../lib/dates'
import { minorInput, parseMinor } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import { auditNew } from './domain'
import type { PlanningData, Scenario } from './domain'
import { OriginFields } from './OriginEditor'
import { originFromScenario, emptyOriginForm, normalizeOriginForm, normalizedTerms } from './originForm'
import type { OriginFormState } from './originForm'

const kinds=[
  {value:'installment',label:'ซื้อสินค้าแบบผ่อน'},
  {value:'cashAdvance',label:'ถอนเงินผ่อน'},
  {value:'paylater',label:'เพิ่มยอด Pay Later'},
  {value:'recurring',label:'เพิ่มรายจ่ายประจำ'},
  {value:'once',label:'เพิ่มรายจ่ายครั้งเดียว'},
  {value:'income',label:'ปรับรายรับสมมติ'},
  {value:'settlement',label:'ปิดหนี้ก่อนกำหนด'},
] as const

export function WhatIfEditor({workspace,planning,original,onClose,onScenario}:{workspace:Workspace;planning:PlanningData;original?:Scenario;onClose:()=>void;onScenario:(scenario:Scenario)=>void}){
  const [kind,setKind]=useState<Scenario['kind']>(original?.kind??'installment')
  const [name,setName]=useState(original?.name??'')
  const [amount,setAmount]=useState(original?minorInput(Number(original.payload.amountMinor??original.payload.amount??0)):'')
  const [date,setDate]=useState(String(original?.payload.date??bangkokToday()))
  const [methodId,setMethodId]=useState(String(original?.payload.methodId??''))
  const [categoryId,setCategoryId]=useState(String(original?.payload.categoryId??workspace.categories.items.find(c=>c.type==='expense'&&!c.archived)?.id??''))
  const [planId,setPlanId]=useState(String(original?.payload.planId??planning.plans.find(p=>p.kind==='installment'&&p.status==='active')?.id??''))
  const [payoff,setPayoff]=useState(original?minorInput(Number(original.payload.payoffMinor??0)):'')
  const [fee,setFee]=useState(minorInput(Number(original?.payload.feeMinor??0)))
  const [purchase,setPurchase]=useState<OriginFormState>(()=>original?.kind==='installment'?originFromScenario(original):emptyOriginForm('installmentPurchase'))
  const [advance,setAdvance]=useState<OriginFormState>(()=>original?.kind==='cashAdvance'?originFromScenario(original):emptyOriginForm('cashAdvance'))
  const origin=kind==='cashAdvance'?advance:purchase
  const setOrigin=kind==='cashAdvance'?setAdvance:setPurchase
  const methods=workspace.methods.items.filter(m=>!m.archived&&(kind==='paylater'?m.kind==='paylater':kind==='cashAdvance'||kind==='installment'?m.kind==='credit':true))
  const debts=planning.plans.filter(p=>p.kind==='installment'&&p.status==='active')
  return <Editor validateFields discardMessage={useDiscardMessage(kind,name,amount,date,methodId,categoryId,planId,payoff,fee,purchase,advance)} title={original?'แก้ไขสถานการณ์':'ทดลองแผน'} description="การทดลองไม่เปลี่ยนรายการจริง ยอดหนี้ หรือรายงาน" onClose={onClose} saveLabel="เปรียบเทียบ" onSave={async()=>{
    if(!name.trim())throw Error('ระบุชื่อสถานการณ์')
    if(kind==='installment'||kind==='cashAdvance'){
      const form=origin
      const originKind=kind==='cashAdvance'?'cashAdvance':'installmentPurchase'
      const normalized=normalizeOriginForm(form,originKind)
      const terms=normalizedTerms(normalized)
      onScenario({...(original??auditNew()),id:original?.id??crypto.randomUUID(),name:name.trim(),kind,convertedId:original?.convertedId??null,payload:{mode:form.mode,amount:normalized.purchaseMinor,purchaseAmount:normalized.purchaseMinor,...(form.mode==='fixed'?{installmentAmount:normalized.schedule.amount}:{}),title:form.title,note:form.note,tripId:form.tripId,subcategoryId:form.subcategoryId,downPaid:form.downPaid,down:normalized.downMinor,count:form.count,first:form.first,date:form.date,rateScaled:normalized.schedule.rateScaled,ratePeriod:form.ratePeriod,fee:normalized.explicitFeeMinor,feeSettlement:form.feeSettlement,feeIncludedInConfirmed:form.feeIncludedInConfirmed,custom:form.custom,debtType:kind==='cashAdvance'?'loan':'installment',categoryId:form.categoryId,methodId:form.methodId||null,receiveMethodId:form.receiveMethodId||null,rows:terms.rows}})
      return
    }
    if(kind==='settlement'){
      const payoffMinor=parseMinor(payoff)
      if(!planId)throw Error('เลือกหนี้ที่ต้องการจำลองการปิด')
      if(!payoffMinor)throw Error('ระบุยอดปิดหนี้ที่ยืนยันกับผู้ให้กู้')
      onScenario({...(original??auditNew()),id:original?.id??crypto.randomUUID(),name:name.trim(),kind,convertedId:null,payload:{planId,date,payoffMinor,feeMinor:parseMinor(fee||'0'),categoryId}})
      return
    }
    const amountMinor=parseMinor(amount)
    if(!amountMinor)throw Error('ระบุจำนวนเงินมากกว่าศูนย์')
    if(kind==='paylater'&&!methods.some(m=>m.id===methodId))throw Error('เลือกผู้ให้บริการ')
    const category=kind==='income'?workspace.categories.items.find(c=>c.type==='income'&&!c.archived&&(c.id===categoryId||c.purpose==='extra'))??workspace.categories.items.find(c=>c.type==='income'&&!c.archived):null
    onScenario({...(original??auditNew()),id:original?.id??crypto.randomUUID(),name:name.trim(),kind,convertedId:original?.convertedId??null,payload:{amount:amountMinor,amountMinor,date,categoryId:category?.id??categoryId,methodId:methodId||null,billingMonth:date.slice(0,7),dueDate:date}})
  }}>
    <div className="form-grid">
      <SearchSelect label="ประเภทการทดลอง" searchable={false} value={kind} options={kinds.map(k=>({value:k.value,label:k.label}))} onChange={value=>setKind(value as Scenario['kind'])}/>
      <label className="field full">ชื่อสถานการณ์ *<input data-initial-focus placeholder="เช่น เปลี่ยนโทรศัพท์ปีหน้า" required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
      {(kind==='installment'||kind==='cashAdvance')&&<OriginFields workspace={workspace} kind={kind==='cashAdvance'?'cashAdvance':'installmentPurchase'} form={origin} onChange={patch=>setOrigin(old=>({...old,...patch}))}/>}
      {kind==='settlement'&&<>
        <SearchSelect label="หนี้ที่ยังผ่อน" value={planId} options={debts.map(p=>({value:p.id,label:p.name}))} onChange={setPlanId}/>
        <DatePicker label="วันที่ปิดหนี้" value={date} onChange={setDate}/>
        <AmountField label="ยอดปิดหนี้ที่ยืนยันแล้ว (บาท)" value={payoff} onChange={setPayoff}/>
        <AmountField label="ค่าธรรมเนียมปิดหนี้ (บาท)" required={false} value={fee} onChange={setFee}/>
        <p className="notice full">ยอดปิดควรรวมงวดค้างวันนี้และงวดตั้งแต่วันปิด หักส่วนที่จ่ายแล้ว และไม่รวมงวดในใบแจ้งยอดบัตร งวดที่ถึงกำหนดระหว่างนี้ยังต้องจ่ายตามเดิม</p>
      </>}
      {kind!=='installment'&&kind!=='cashAdvance'&&kind!=='settlement'&&<>
        <AmountField label="จำนวนเงิน (บาท)" value={amount} onChange={setAmount}/>
        <DatePicker label="วันที่" value={date} onChange={setDate}/>
        {(kind==='paylater')&&<SearchSelect label="ผู้ให้บริการ" value={methodId} options={methods.map(m=>({value:m.id,label:m.name}))} onChange={setMethodId}/>}
        {kind!=='income'&&kind!=='paylater'&&<SearchSelect label="หมวดหมู่" value={categoryId} options={workspace.categories.items.filter(c=>c.type==='expense'&&!c.archived).map(c=>({value:c.id,label:c.name}))} onChange={setCategoryId}/>}
      </>}
    </div>
  </Editor>
}
