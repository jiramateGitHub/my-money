import { bangkokToday } from '../../lib/dates'
import type { Workspace } from '../settings/schema'
import { isPlanningRelevant, transactionFields } from '../transactions/domain'
import type { EntryFields } from '../transactions/domain'
import { auditNew } from './domain'
import type { Installment, Plan, ScheduleInput } from './domain'
import type { OriginCommand } from './repository'
import { cashReceiveKinds,normalizedTerms } from './originForm'
import type { FeeSettlement, OriginKind } from './originForm'

export type OriginDraft={
  kind:OriginKind
  title:string
  date:string
  amountMinor:number
  categoryId:string
  subcategoryId:string|null
  methodId:string|null
  receiveMethodId:string|null
  tripId:string|null
  note:string
  downMinor:number
  downPaid:boolean
  schedule:ScheduleInput
  feeSettlement:FeeSettlement
  explicitFeeMinor?:number
  feeIncludedInConfirmed?:boolean
  terms?:Installment
  purchaseId:string
  planId:string
  downPaymentId:string
  feePaymentId:string
}

export function cashAdvanceReceived(amountMinor:number,feeMinor:number,feeSettlement:FeeSettlement){
  if(feeSettlement==='withheld'){
    if(feeMinor>=amountMinor)throw Error('ค่าธรรมเนียมที่หักต้องน้อยกว่ายอดถอน')
    return amountMinor-feeMinor
  }
  return amountMinor
}

export function termsFromDraft(draft:OriginDraft,today=bangkokToday()):Installment{
  if(draft.terms)return draft.terms
  const downMinor=draft.kind==='cashAdvance'?0:draft.downMinor
  return normalizedTerms({kind:draft.kind,purchaseMinor:draft.amountMinor,downMinor,
    schedule:{...draft.schedule,down:downMinor},feeSettlement:draft.feeSettlement,
    explicitFeeMinor:draft.explicitFeeMinor??draft.schedule.fee,
    feeIncludedInConfirmed:draft.feeIncludedInConfirmed??true},today)
}

export function buildOriginCommand(draft:OriginDraft,workspace:Workspace,today=bangkokToday()):OriginCommand{
  if(draft.date>today)throw Error('วันที่ในอนาคตยังบันทึกเป็นรายการผ่อนจริงไม่ได้')
  const category=workspace.categories.items.find(c=>c.id===draft.categoryId&&c.type==='expense'&&!c.archived)
  if(!category)throw Error('กรุณาเลือกหมวดหมู่ที่ใช้งานได้')
  if(draft.subcategoryId&&!category.children.some(c=>c.id===draft.subcategoryId&&!c.archived))throw Error('หมวดหมู่ย่อยไม่ถูกต้อง')
  const method=workspace.methods.items.find(m=>m.id===draft.methodId&&!m.archived)
  if(!method)throw Error(draft.kind==='cashAdvance'?'เลือกบัตรหรือวงเงินที่ใช้ถอน':'เลือกบัตรเครดิต')
  if(draft.kind==='installmentPurchase'&&method.kind!=='credit')throw Error('ผ่อนสินค้าผ่านบัตรต้องเลือกบัตรเครดิต')
  if(draft.kind==='installmentPurchase'&&!method.card)throw Error('กรุณาเลือกบัตรเครดิต')
  if(draft.kind==='cashAdvance'&&method.kind!=='credit'&&method.kind!=='other')throw Error('เลือกบัตรหรือวงเงินที่ใช้ถอน')
  if(draft.kind==='cashAdvance'){
    const receive=workspace.methods.items.find(m=>m.id===draft.receiveMethodId&&!m.archived&&(cashReceiveKinds() as readonly string[]).includes(m.kind))
    if(!receive)throw Error('เลือกบัญชีเงินสด โอน หรือเดบิตที่รับเงิน')
  }
  const explicitFee=draft.explicitFeeMinor??draft.schedule.fee
  if(draft.kind==='cashAdvance')cashAdvanceReceived(draft.amountMinor,explicitFee,draft.feeSettlement)
  const terms=termsFromDraft({...draft,explicitFeeMinor:explicitFee},today)
  const plan:Plan={...auditNew(),id:draft.planId,kind:'installment',name:draft.title,categoryId:draft.categoryId,subcategoryId:draft.subcategoryId,methodId:draft.methodId,provider:method.provider??method.name,note:draft.note,status:'active',inactiveFrom:null,terms:{...terms,originTransactionId:draft.purchaseId,feeSettlement:draft.feeSettlement,explicitFeeMinor:explicitFee||null,feeIncludedInConfirmed:draft.feeIncludedInConfirmed??true}}
  const received=draft.kind==='cashAdvance'?cashAdvanceReceived(draft.amountMinor,explicitFee,draft.feeSettlement):draft.amountMinor
  const purchase:EntryFields=transactionFields.parse({
    date:draft.date,month:draft.date.slice(0,7),title:draft.title,type:draft.kind==='cashAdvance'?'income':'expense',
    amountMinor:received,status:'settled',categoryId:draft.kind==='cashAdvance'?(workspace.categories.items.find(c=>c.purpose==='extra'&&!c.archived)?.id??draft.categoryId):draft.categoryId,
    subcategoryId:draft.kind==='cashAdvance'?null:draft.subcategoryId,paymentMethodId:draft.kind==='cashAdvance'?draft.receiveMethodId:draft.methodId,
    treatment:draft.kind==='cashAdvance'?'loanProceeds':'installmentPurchase',cardId:null,billingMonth:null,cardDue:null,
    occurrenceId:null,planId:null,statementId:null,originPlanId:draft.planId,tripId:draft.kind==='cashAdvance'?null:draft.tripId,
    planningRelevant:true,note:draft.note,importKey:null,
  })
  if(purchase.planningRelevant!==isPlanningRelevant(purchase))throw Error('ข้อมูลสำหรับแผนไม่สอดคล้องกัน')
  const command:OriginCommand={kind:'origin',purchase,purchaseId:draft.purchaseId,plan}
  if(draft.kind==='installmentPurchase'&&draft.downMinor>0&&draft.downPaid)command.downPayment={id:draft.downPaymentId,amount:draft.downMinor,date:draft.date,methodId:draft.receiveMethodId}
  if(draft.feeSettlement==='paidNow'&&explicitFee>0)command.feePayment={id:draft.feePaymentId,amount:explicitFee,date:draft.date,methodId:draft.receiveMethodId}
  return command
}

export function schedulePreview(terms:Installment){
  const interest=terms.rows.every(r=>r.interestMinor!==null)?terms.rows.reduce((a,r)=>a+(r.interestMinor??0),0):null
  const scheduledFees=terms.rows.every(r=>r.feeMinor!==null)?terms.rows.reduce((a,r)=>a+(r.feeMinor??0),0):null
  const repayment=terms.rows.reduce((a,r)=>a+r.amountMinor,0)
  const explicitFee=terms.explicitFeeMinor??0
  const financedGap=terms.principalMinor===null?null:Math.max(0,repayment-terms.principalMinor)
  return {principal:terms.principalMinor,down:terms.downMinor,installment:terms.rows[0]?.amountMinor??0,interest,fees:scheduledFees??(explicitFee||null),explicitFee,repayment,totalCost:repayment+terms.downMinor+(terms.feeSettlement==='paidNow'||terms.feeSettlement==='withheld'?explicitFee:0),financingGap:financedGap,first:terms.rows[0]?.dueDate??null,last:terms.rows.at(-1)?.dueDate??null,confidence:terms.confidence,rows:terms.rows,feeSettlement:terms.feeSettlement??null}
}
