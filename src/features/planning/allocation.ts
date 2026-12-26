import { sumMinor } from '../transactions/domain'
import type { Occurrence, Plan } from './domain'

const share=(paid:number,part:number,total:number)=>total>0?Number(BigInt(paid)*BigInt(part)/BigInt(total)):0

export type OccurrenceAllocation={
  paid:number
  remaining:number
  principalPaid:number|null
  principalRemaining:number|null
  interestPaid:number|null
  feePaid:number|null
}

export function allocateOccurrence(event:Occurrence):OccurrenceAllocation{
  const paid=Math.min(event.amount,event.historical?event.amount:event.paid)
  const remaining=event.cancelled?0:Math.max(0,event.amount-paid-(event.rolled??0))
  if(event.kind==='down'){
    return {paid,remaining,principalPaid:paid,principalRemaining:remaining,interestPaid:0,feePaid:0}
  }
  const principal=event.row?.principalMinor??null
  if(principal===null)return {paid,remaining,principalPaid:null,principalRemaining:null,interestPaid:null,feePaid:null}
  const principalPaid=share(paid,principal,event.amount)
  const charge=paid-principalPaid
  const interest=event.row?.interestMinor
  const fees=event.row?.feeMinor
  if(interest==null||fees==null)return {paid,remaining,principalPaid,principalRemaining:Math.max(0,principal-principalPaid),interestPaid:null,feePaid:null}
  const feePaid=interest+fees>0?share(charge,fees,interest+fees):0
  return {paid,remaining,principalPaid,principalRemaining:Math.max(0,principal-principalPaid),interestPaid:charge-feePaid,feePaid}
}

export function planDebtSummary(plan:Plan,events:Map<string,Occurrence>){
  const items=[...events.values()].filter(e=>e.ownerId===plan.id)
  const open=items.filter(e=>!e.cancelled&&e.remaining>0)
  const payable=open.filter(e=>!e.coveredBy)
  const remainingScheduled=sumMinor(payable.map(e=>e.remaining))
  const next=payable.sort((a,b)=>a.due.localeCompare(b.due))[0]??null
  if(plan.kind!=='installment'){
    return {remainingScheduled,remainingPrincipal:null as number|null,interest:null as number|null,fees:null as number|null,nextAmount:next?.remaining??null,nextDue:next?.due??null,paidCount:items.filter(e=>e.kind==='installment'&&!e.remaining).length,totalCount:0,coveredRemaining:0}
  }
  const known=plan.terms.rows.every(r=>r.principalMinor!==null)
  let remainingPrincipal:number|null=known?0:null
  if(known){
    remainingPrincipal=sumMinor(plan.terms.rows.map(row=>{
      const event=items.find(e=>e.id===plan.id+':'+row.ordinal)
      if(!event||event.cancelled)return 0
      return allocateOccurrence(event).principalRemaining??0
    }))
    const down=items.find(e=>e.kind==='down')
    if(down&&!down.cancelled)remainingPrincipal=sumMinor([remainingPrincipal,allocateOccurrence(down).principalRemaining??0])
  }
  const interest=plan.terms.rows.every(r=>r.interestMinor!==null)?sumMinor(plan.terms.rows.map(r=>r.interestMinor??0)):null
  const scheduledFees=plan.terms.rows.every(r=>r.feeMinor!==null)?sumMinor(plan.terms.rows.map(r=>r.feeMinor??0)):null
  const fees=plan.terms.feeSettlement==='withheld'||plan.terms.feeSettlement==='paidNow'?plan.terms.explicitFeeMinor??0:scheduledFees??plan.terms.explicitFeeMinor??null
  return {
    remainingScheduled,
    remainingPrincipal,
    interest,
    fees,
    nextAmount:next?.remaining??null,
    nextDue:next?.due??null,
    paidCount:items.filter(e=>e.kind==='installment'&&e.remaining===0).length,
    totalCount:plan.terms.rows.length,
    coveredRemaining:sumMinor(open.filter(e=>e.coveredBy).map(e=>e.remaining)),
  }
}
