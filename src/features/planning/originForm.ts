import { bangkokToday } from '../../lib/dates'
import { minorInput, parseMinor } from '../../lib/money'
import { makeSchedule } from './domain'
import type { Installment, Scenario, ScheduleInput, ScheduleRow } from './domain'

export type FeeSettlement='financed'|'withheld'|'paidNow'
export type OriginKind='installmentPurchase'|'cashAdvance'

export type OriginFormState={
  title:string;date:string;amount:string;installmentAmount:string;categoryId:string;subcategoryId:string;methodId:string;receiveMethodId:string
  down:string;downPaid:boolean;estimated?:boolean;prior?:number;count:number;first:string;mode:Installment['mode'];rate:string;ratePeriod:'year'|'month'
  fee:string;feeSettlement:FeeSettlement;feeIncludedInConfirmed:boolean;custom:string;note:string;tripId:string
}

export type NormalizedOrigin={
  kind:OriginKind
  purchaseMinor:number
  downMinor:number
  explicitFeeMinor:number
  feeSettlement:FeeSettlement
  feeIncludedInConfirmed:boolean
  schedule:ScheduleInput
}

export function emptyOriginForm(kind:OriginKind,methodId=''):OriginFormState{
  return {title:'',date:bangkokToday(),amount:'',installmentAmount:'',categoryId:'',subcategoryId:'',methodId,receiveMethodId:'',down:'0.00',downPaid:true,count:6,first:bangkokToday(),mode:'zero',rate:'0',ratePeriod:'year',fee:'0.00',feeSettlement:kind==='cashAdvance'?'withheld':'financed',feeIncludedInConfirmed:true,custom:'',note:'',tripId:''}
}

function parseRate(rate:string){
  const value=Number(rate)
  if(!/^\d{1,3}(?:\.\d{1,4})?$/.test(rate)||value>100)throw Error('ดอกเบี้ยต้องอยู่ระหว่าง 0–100%')
  return Math.round(value*10000)
}

function parseCustom(custom:string):ScheduleRow[]{
  return custom.trim().split(/\r?\n/).filter(Boolean).map((line,i)=>{
    const [dueDate,a,p,interest,f]=line.split(',').map(v=>v.trim())
    return {ordinal:i+1,dueDate,amountMinor:parseMinor(a??''),principalMinor:p?parseMinor(p):null,interestMinor:interest?parseMinor(interest):null,feeMinor:f?parseMinor(f):null}
  })
}

export function normalizeOriginForm(form:OriginFormState,kind:OriginKind):NormalizedOrigin{
  const purchaseMinor=parseMinor(form.amount)
  const downMinor=kind==='cashAdvance'?0:parseMinor(form.down||'0')
  const explicitFeeMinor=parseMinor(form.fee||'0')
  if(downMinor>purchaseMinor)throw Error('เงินดาวน์ต้องไม่เกินยอดซื้อ')
  const custom=form.mode==='custom'?parseCustom(form.custom):undefined
  const schedule:ScheduleInput=form.mode==='fixed'
    ?{mode:'fixed',amount:parseMinor(form.installmentAmount||''),principal:purchaseMinor-downMinor,down:downMinor,count:form.count,first:form.first,rateScaled:0,ratePeriod:'year',fee:explicitFeeMinor,prior:form.prior??0,custom,debtType:kind==='cashAdvance'?'loan':'installment'}
    :{mode:form.mode,amount:purchaseMinor,principal:null,down:downMinor,count:form.count,first:form.first,rateScaled:parseRate(form.rate),ratePeriod:form.ratePeriod,fee:explicitFeeMinor,prior:form.prior??0,custom,debtType:kind==='cashAdvance'?'loan':'installment'}
  if(form.mode==='fixed'&&!form.installmentAmount.trim())throw Error('ระบุยอดผ่อนตามธนาคาร')
  return {kind,purchaseMinor,downMinor,explicitFeeMinor,feeSettlement:form.feeSettlement,feeIncludedInConfirmed:form.feeIncludedInConfirmed,schedule}
}

export function originScheduleInput(form:OriginFormState,kind:OriginKind):ScheduleInput{
  return normalizeOriginForm(form,kind).schedule
}

function split(total:number,count:number,i:number){
  return Math.floor(total/count)+(i===count-1?total%count:0)
}

export function originTerms(form:OriginFormState,kind:OriginKind,today=bangkokToday()):Installment{
  return normalizedTerms(normalizeOriginForm(form,kind),today)
}

export function normalizedTerms(normalized:NormalizedOrigin,today=bangkokToday()):Installment{
  const mode=normalized.schedule.mode
  const includeFeeInRows=normalized.feeSettlement==='financed'&&mode!=='fixed'&&mode!=='custom'
  const terms=makeSchedule({...normalized.schedule,fee:includeFeeInRows?normalized.explicitFeeMinor:0},today)
  const addFee=normalized.feeSettlement==='financed'&&!normalized.feeIncludedInConfirmed&&normalized.explicitFeeMinor>0&&(mode==='fixed'||mode==='custom')
  const rows=addFee?terms.rows.map((row,i)=>{
    const extra=split(normalized.explicitFeeMinor,terms.rows.length,i)
    const feeMinor=row.feeMinor===null?extra:row.feeMinor+extra
    return {...row,amountMinor:row.amountMinor+extra,feeMinor:row.principalMinor===null||row.interestMinor===null?row.feeMinor:feeMinor}
  }):terms.rows
  if(terms.principalMinor!==null&&rows.reduce((a,r)=>a+r.amountMinor,0)<terms.principalMinor)throw Error('ยอดผ่อนรวมต่ำกว่าเงินต้น')
  return {...terms,rows,explicitFeeMinor:normalized.explicitFeeMinor||null,feeSettlement:normalized.feeSettlement,feeIncludedInConfirmed:normalized.feeIncludedInConfirmed}
}

export function originFromScenario(scenario:Scenario):OriginFormState{
  const kind=scenario.kind==='cashAdvance'?'cashAdvance':'installmentPurchase'
  const p=scenario.payload
  const form=emptyOriginForm(kind,String(p.methodId??''))
  // Earlier drafts sometimes kept the custom rows without their editable text.
  const rows=Array.isArray(p.custom)?p.custom:Array.isArray(p.rows)?p.rows:[]
  const custom=typeof p.custom==='string'&&p.custom.trim()?p.custom:
    p.mode==='custom'?rows.map(row=>[row.dueDate,...[row.amountMinor,row.principalMinor,row.interestMinor,row.feeMinor]
      .map(value=>value==null?'':minorInput(value))].join(',')).join('\n'):''
  return {
    ...form,title:String(p.title??scenario.name),note:String(p.note??''),tripId:String(p.tripId??''),
    categoryId:String(p.categoryId??''),subcategoryId:String(p.subcategoryId??''),downPaid:p.downPaid!==false,
    amount:minorInput(Number(p.purchaseAmount??p.amount??0)),
    installmentAmount:p.mode==='fixed'&&p.installmentAmount!=null?minorInput(Number(p.installmentAmount)):'',
    receiveMethodId:String(p.receiveMethodId??''),down:minorInput(Number(p.down??0)),count:Number(p.count??6),
    first:String(p.first??form.first),mode:(p.mode as OriginFormState['mode'])??'zero',
    rate:String(Number(p.rateScaled??0)/10000),ratePeriod:(p.ratePeriod as 'year'|'month')??'year',
    fee:minorInput(Number(p.fee??0)),feeSettlement:(p.feeSettlement as FeeSettlement)??form.feeSettlement,
    feeIncludedInConfirmed:p.feeIncludedInConfirmed!==false,custom,date:String(p.date??form.date)
  }
}

export function cashReceiveKinds(){
  return ['cash','bank','debit'] as const
}
