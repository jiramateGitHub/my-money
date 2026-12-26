import { cashTotals, sumMinor, linked } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
import { mergeEntries } from '../planning/domain'
import type { Occurrence, PlanningData } from '../planning/domain'

type Parts={principal:number;interest:number;fees:number;combined:number;unknown:number}
const zero=():Parts=>({principal:0,interest:0,fees:0,combined:0,unknown:0})
const chronological=(a:Entry,b:Entry)=>a.date.localeCompare(b.date)||a.createdAt.toMillis()-b.createdAt.toMillis()||a.id.localeCompare(b.id)
const share=(paid:number,part:number,total:number)=>total>0?Number(BigInt(paid)*BigInt(part)/BigInt(total)):0
export function reportModel(selected:Entry[],planning:PlanningData,events:Map<string,Occurrence>,start:string,end:string,today:string){
  const entries=selected.filter(e=>!e.deletedAt&&e.date>=start&&e.date<=end)
  const totals=cashTotals(entries,today),parts=zero(),categories=new Map<string,number>(),recurring=new Map<string,number>()
  let debtCash=0,unrecordedPurchases=0
  const recorded=new Map<string,number>(),cumulative=new Map<string,number>()
  const all=mergeEntries(planning.entries,selected).filter(e=>e.status==='settled'&&e.date<=today).sort(chronological)
  for(const e of all)if(e.treatment==='cardPurchase'&&e.cardId&&e.billingMonth){const key=e.cardId+':'+e.billingMonth;recorded.set(key,sumMinor([recorded.get(key)??0,e.amountMinor]))}
  const add=(map:Map<string,number>,id:string,value:number)=>{if(value)map.set(id,sumMinor([map.get(id)??0,value]))}
  function consume(id:string,value:number,include:boolean){if(include)add(categories,id,value)}
  function allocate(event:Occurrence,amount:number,include:boolean){
    const before=cumulative.get(event.id)??0,after=before+amount
    cumulative.set(event.id,after)
    if(event.kind==='installment'||event.kind==='down'){
      const p=event.kind==='down'?event.amount:event.row?.principalMinor??null
      if(p===null){if(include)parts.unknown+=amount;return}
      const cap=(n:number)=>Math.min(event.amount,n)
      const principal=share(cap(after),p,event.amount)-share(cap(before),p,event.amount)
      const charge=amount-principal
      if(include){
        parts.principal+=principal
        const interest=event.kind==='down'?0:event.row?.interestMinor
        const fees=event.kind==='down'?0:event.row?.feeMinor
        if(interest==null||fees==null)parts.combined+=charge
        else{
          const chargeAt=(n:number)=>cap(n)-share(cap(n),p,event.amount)
          const f=share(chargeAt(after),fees,interest+fees)-share(chargeAt(before),fees,interest+fees)
          parts.fees+=f;parts.interest+=charge-f
        }
        consume(event.categoryId,charge,true)
      }
      return
    }
    if(event.statement){
      const s=event.statement
      let offset=0
      const slice=(size:number)=>{const value=(n:number)=>Math.min(size,Math.max(0,n-offset));const result=value(after)-value(before);offset+=size;return result}
      for(const c of s.covered){const v=slice(c.amountMinor),source=events.get(c.occurrenceId);if(v&&source)allocate(source,v,include);else if(v&&include)parts.unknown+=v}
      const fee=slice(s.feesMinor)
      if(include){parts.combined+=fee;consume(event.categoryId,fee,true)}
      slice(Math.min(s.purchasesMinor,recorded.get(s.id)??0))
      const unrecorded=slice(Math.max(0,s.purchasesMinor-(recorded.get(s.id)??0)))
      if(include){unrecordedPurchases+=unrecorded;consume(event.categoryId,unrecorded,true)}
      for(const c of s.carriedFrom){const v=slice(c.amountMinor),source=events.get(c.statementId);if(v&&source)allocate(source,v,include);else if(v&&include)parts.unknown+=v}
      const external=slice(s.openingBalanceMinor-sumMinor(s.carriedFrom.map(c=>c.amountMinor)))
      if(include)parts.unknown+=external+Math.max(0,after-offset)-Math.max(0,before-offset)
      return
    }
    if(event.kind==='paylater'){if(include)parts.unknown+=amount;return}
    if(include){consume(event.categoryId,amount,true);if(event.kind==='recurring')add(recurring,event.categoryId,amount)}
  }
  // Replay linked cash history outside the selected period only to determine cumulative allocation.
  const selectedIds=new Set(entries.map(e=>e.id))
  for(const e of all){
    if(e.type!=='expense')continue
    const include=selectedIds.has(e.id)&&e.date>=start&&e.date<=end
    const event=e.occurrenceId?events.get(e.occurrenceId):undefined
    if(event){if(include&&['installment','down','statement','paylater'].includes(event.kind))debtCash+=e.amountMinor;allocate(event,e.amountMinor,include)}
    else if(include){if(linked(e)){parts.unknown+=e.amountMinor;debtCash+=e.amountMinor}else if(e.treatment==='loanProceeds'){/* financing, not consumption */}else consume(e.categoryId,e.amountMinor,true)}
  }
  const schedule=[...events.values()].filter(e=>e.date>=start&&e.date<=end&&!e.cancelled&&!e.coveredBy&&!e.historical&&!e.pendingEntry).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))
  const obligations={installments:0,statements:0,estimates:0,paylater:0}
  for(const e of events.values()){
    if(e.kind==='installment'||e.kind==='down')obligations.installments=sumMinor([obligations.installments,e.cashRemaining])
    else if(e.kind==='statement')obligations.statements=sumMinor([obligations.statements,e.cashRemaining])
    else if(e.kind==='estimate')obligations.estimates=sumMinor([obligations.estimates,e.cashRemaining])
    else if(e.kind==='paylater')obligations.paylater=sumMinor([obligations.paylater,e.cashRemaining])
  }
  return {...totals,obligations,net:totals.cashIn-totals.cashOut,financing:totals.cashIn-totals.actualEarned,parts,categories,recurring,debtCash,unrecordedPurchases,consumption:sumMinor([...categories.values()]),schedule}
}
