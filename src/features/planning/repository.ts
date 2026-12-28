import { claimSlip } from '../slips/repository'
import { incomeSlot } from '../transactions/repository'
import { collection, doc, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, where, documentId } from 'firebase/firestore'
import type { QueryConstraint, QueryDocumentSnapshot } from 'firebase/firestore'
import { measure } from '../../lib/queryMetrics'
import { ownerDb } from '../../lib/firestore'
import { bangkokToday } from '../../lib/dates'
import { cardCycle, transactionSchema, transactionFields, sumMinor } from '../transactions/domain'
import type { Entry, EntryFields } from '../transactions/domain'
import { planLocked, adjustmentSchema, auditNew, buildOccurrences, matchingEntries, paylaterBillId, paylaterBillSchema, paylaterBillsOf, planSchema, statementSchema, statementTotal } from './domain'
import type { Adjustment, Occurrence, PayLaterBill, Plan, PlanningData, Statement } from './domain'
import { financeSchema,tripsSchema } from '../settings/schema'
import type { Workspace } from '../settings/schema'

export const planningKey=(uid:string)=>['uid',uid,'planningInputs'] as const
async function readAll(uid:string,path:string,constraints:QueryConstraint[]=[],signal?:AbortSignal){
  const ref=collection(ownerDb(uid),'users',uid,path)
  const result:QueryDocumentSnapshot[]=[]
  let cursor:QueryDocumentSnapshot|undefined
  while(true){
    signal?.throwIfAborted()
    const page=await getDocsFromServer(query(ref,...constraints,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(200)))
    measure('planning '+path,1,Math.max(1,page.size))
    signal?.throwIfAborted()
    result.push(...page.docs)
    if(page.size<200)return result
    cursor=page.docs.at(-1)
  }
}
export async function loadPlanning(uid:string,signal?:AbortSignal):Promise<PlanningData>{
  // Read guards before dependent statements/entries. A subsequent mutation
  // changes the guard, so the transaction cannot commit a stale aggregate.
  const [plans,adjustments,history,paylaterBills]=await Promise.all([
    readAll(uid,'plans',[],signal),readAll(uid,'adjustments',[],signal),readAll(uid,'monthlyConfigs',[],signal),readAll(uid,'paylaterBills',[],signal),
  ])
  const statements=await readAll(uid,'statements',[],signal)
  const entries=await readAll(uid,'transactions',[where('planningRelevant','==',true)],signal)
  return {financeHistory:history.map(s=>financeSchema.parse(s.data())),plans:plans.map(s=>planSchema.parse({...s.data(),id:s.id})),statements:statements.map(s=>statementSchema.parse({...s.data(),id:s.id})),adjustments:adjustments.map(s=>adjustmentSchema.parse({...s.data(),occurrenceId:s.id})),entries:entries.map(s=>transactionSchema.parse({...s.data(),id:s.id})),paylaterBills:paylaterBills.map(s=>paylaterBillSchema.parse({...s.data(),id:s.id}))}
}
type PaymentCommand={slipHash?:string;slipTime?:string;kind:'payment';eventId:string;id:string;amount:number;date:string;methodId:string|null;existing?:Entry;edit?:Entry;remove?:boolean;finalize?:boolean}
type AdjustmentCommand={kind:'adjust';eventId:string;due:string|null;amount:number|null;cancelled?:boolean}
export type PayLaterRow={billingMonth:string;amountMinor:number;dueDate:string;note?:string;unlockPaid?:boolean}
export type OriginCommand={source?:Entry;kind:'origin';purchase:EntryFields;purchaseId:string;plan:Plan;downPayment?:{id:string;amount:number;date:string;methodId:string|null};feePayment?:{id:string;amount:number;date:string;methodId:string|null}}
type Command=
  | {kind:'plan';plan:Plan}
  | {kind:'statement';statement:Statement;remove?:boolean;create?:boolean}
  | {kind:'paylater';methodId:string;rows:PayLaterRow[]}
  | {kind:'split';source:Entry;parts:{id:string;date:string;title:string;amountMinor:number}[]}
  | {kind:'attach';entryRevision?:number;planId:string;revision:number;source?:Entry;purchaseId:string;title:string;date:string;tripId:string|null;note:string;amountMinor:number}
  | OriginCommand
  | AdjustmentCommand
  | PaymentCommand
  | {kind:'payOverdue';payments:Pick<PaymentCommand,'eventId'|'id'|'amount'>[];date:string;methodId:string|null}
export type PlanningCommand=Command
type ChangedEntry={entry:Entry;oldMonth?:string;oldTripId?:string|null}
export type PlanningResult={data:PlanningData;entries:ChangedEntry[]}
type RecordValue=Plan|Statement|Adjustment|Entry|PayLaterBill
type Write={path:string;previous:RecordValue|undefined;next?:RecordValue}
const replace=<T>(rows:T[],item:T,id:(v:T)=>string)=>[...rows.filter(v=>id(v)!==id(item)),item]
const conflict=()=>Error('ข้อมูลเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง')

/** Build a small write set from the complete cached inputs. Every financial
 * mutation checks and advances the affected document revisions atomically. */
export function preparePlanning(data:PlanningData,ws:Workspace,command:Command,today=bangkokToday()){
  let next={...data}
  const writes=new Map<string,Write>(),changed:ChangedEntry[]=[]
  const events=buildOccurrences(data,ws,today)
  const findPlan=(id:string)=>data.plans.find(p=>p.id===id)
  const findStatement=(id:string)=>data.statements.find(s=>s.id===id)
  const findPayLater=(id:string)=>paylaterBillsOf(data).find(b=>b.id===id)
  const findAdjustment=(id:string)=>data.adjustments.find(a=>a.occurrenceId===id)
  const now=Timestamp.now()
  function write(path:string,previous:RecordValue|undefined,value?:RecordValue){
    const first=writes.get(path)
    const original=first?first.previous:previous
    const record=value?{...value,revision:(original?.revision??0)+1,createdAt:original?.createdAt??now,updatedAt:now}:undefined
    writes.set(path,{path,previous:original,next:record})
    return record
  }
  function plan(p:Plan){const v=write('plans/'+p.id,findPlan(p.id),p) as Plan;next={...next,plans:replace(next.plans,v,p=>p.id)}}
  function statement(s:Statement){const v=write('statements/'+s.id,findStatement(s.id),s) as Statement;next={...next,statements:replace(next.statements,v,s=>s.id)}}
  function paylater(b:PayLaterBill){const v=write('paylaterBills/'+b.id,findPayLater(b.id),b) as PayLaterBill;next={...next,paylaterBills:replace(paylaterBillsOf(next),v,x=>x.id)}}
  function adjustment(a:Adjustment){const v=write('adjustments/'+a.occurrenceId,findAdjustment(a.occurrenceId),a) as Adjustment;next={...next,adjustments:replace(next.adjustments,v,a=>a.occurrenceId)}}
  function ensureAdjustment(e:Occurrence,patch:Partial<Adjustment>={}){
    const old=next.adjustments.find(a=>a.occurrenceId===e.id)
    adjustment(adjustmentSchema.parse({...auditNew(),occurrenceId:e.id,ownerId:e.ownerId,originalDueDate:e.date,originalAmountMinor:e.originalAmount,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:false,...(!e.ownerId&&!e.statement?{virtual:{name:e.name,type:e.type,categoryId:e.categoryId}}:{}),...old,...patch}))
  }
  function cycleGuard(s:Pick<Statement,'id'|'cardId'|'dueDate'>){
    const key='card-guard:'+s.id
    adjustment(findAdjustment(key)??{...auditNew(),occurrenceId:key,ownerId:s.cardId,originalDueDate:s.dueDate,originalAmountMinor:0,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:false})
  }
  function touch(e:Occurrence){
    if(e.ownerId){const p=next.plans.find(p=>p.id===e.ownerId);if(!p)throw conflict();plan(p)}
    else if(e.statement){const s=next.statements.find(s=>s.id===e.id);if(!s)throw conflict();statement(s);cycleGuard(s)}
    else if(e.paylater){const b=paylaterBillsOf(next).find(v=>v.id===e.id);if(!b)throw conflict();paylater(b)}
    else if(!e.pendingEntry)ensureAdjustment(e, next.adjustments.some(a=>a.occurrenceId===e.id)?{}:{amountMinor:e.amount,virtual:{name:e.name,type:e.type,categoryId:e.categoryId}})
  }
  function updateEntry(e:Entry,old?:Entry){
    const v=write('transactions/'+e.id,old,transactionSchema.parse(e)) as Entry
    next={...next,entries:next.entries.filter(e=>e.id!==v.id)}
    if(v.planningRelevant&&!v.deletedAt)next.entries=[...next.entries,v]
    changed.push({entry:v,oldMonth:old?.month,oldTripId:old?.tripId})
  }
  function validateTrip(id:string|null|undefined,previous?:Entry){
    if(id&&!ws.trips.items.some(t=>t.id===id&&(!t.archived||previous?.tripId===id)))throw Error('ทริปนี้ไม่พร้อมใช้งาน')
  }
  function checkSource(source:Entry,methodId:string|null){
    if(source.type!=='expense'||source.status!=='settled'||source.deletedAt||source.originPlanId||source.planId||source.occurrenceId||source.statementId||!['ordinary','cardPurchase'].includes(source.treatment))throw Error('เลือกได้เฉพาะยอดซื้อที่ยังไม่เชื่อมแผน')
    if(source.treatment==='cardPurchase'){
      if(source.cardId!==methodId)throw Error('กรุณาเลือกบัตรใบเดิม')
      const key=source.cardId+':'+source.billingMonth
      if(findStatement(key))throw Error('รอบบัตรนี้มีใบแจ้งยอดแล้ว กรุณาตรวจสอบก่อนแปลงเป็นผ่อน')
      cycleGuard({id:key,cardId:source.cardId!,dueDate:source.cardDue!})
    }
  }
  function applyOccurrenceChange(command:PaymentCommand|AdjustmentCommand){
    const e=events.get(command.eventId)
    if(!e||e.kind==='estimate'||e.historical||e.coveredBy)throw Error('รายการนี้ต้องจัดการจากใบแจ้งยอดหรือแผนต้นทาง')
    if(command.kind==='adjust'){
      if(e.pendingEntry)throw Error('ปรับรายการรอดำเนินการจากสมุดรายการ')
      if(command.amount!==null&&(!e.estimated||!['recurring','once','other','income'].includes(e.kind)||command.amount<e.paid+e.rolled||command.amount<=0))throw Error('ปรับยอดได้เฉพาะยอดประมาณการและต้องไม่ต่ำกว่ายอดชำระแล้ว')
      touch(e)
      ensureAdjustment(e,{rescheduledDate:command.due,amountMinor:command.amount??findAdjustment(e.id)?.amountMinor??null,finalized:command.amount!==null||findAdjustment(e.id)?.finalized===true,...(command.cancelled!==undefined?{cancelled:command.cancelled}:{})})
      return
    }
    applyPayment(command,e)
  }
  if(command.kind==='plan'){
    const p=planSchema.parse(command.plan),old=findPlan(p.id)
    if(old&&p.revision!==old.revision)throw conflict()
    const cat=ws.categories.items.find(c=>c.id===p.categoryId&&c.type==='expense')
    if(!cat||cat.archived&&old?.categoryId!==cat.id||p.subcategoryId&&!cat.children.some(c=>c.id===p.subcategoryId&&(!c.archived||old?.subcategoryId===c.id)))throw Error('เลือกหมวดรายจ่ายที่ใช้งานได้')
    if(p.methodId&&!ws.methods.items.some(m=>m.id===p.methodId&&(!m.archived||old?.methodId===m.id)))throw Error('เลือกวิธีชำระที่ใช้งานได้')
    if(p.status!=='active'&&!p.inactiveFrom)throw Error('ระบุวันที่หยุดแผน')
    if(p.kind==='installment'&&p.terms.rows.slice(0,p.terms.priorPaidCount).some(r=>r.dueDate>today))throw Error('งวดที่จ่ายแล้วต้องไม่อยู่ในอนาคต')
    if(old){
      const locked=planLocked(old,events,data,today)
      if(locked&&(p.kind!==old.kind||JSON.stringify(p.terms)!==JSON.stringify(old.terms)||p.categoryId!==old.categoryId||p.subcategoryId!==old.subcategoryId||p.methodId!==old.methodId))throw Error('แผนมีประวัติแล้ว ให้ปรับรอบจ่ายหรือสร้างแผนใหม่แทน')
    }
    plan(p)
  }else if(command.kind==='statement'){
    const s=statementSchema.parse(command.statement),old=findStatement(s.id)
    if(command.create&&old)throw Error('รอบนี้มีใบแจ้งยอดแล้ว กรุณาเลือกแก้ไขใบเดิม')
    const event=events.get(s.id)
    if(old&&(old.revision!==s.revision||event?.directPaid||event?.rolled))throw Error('ใบแจ้งยอดมีการชำระหรือยกยอดแล้ว ไม่สามารถแก้ไขได้')
    const card=ws.methods.items.find(m=>m.id===s.cardId&&m.kind==='credit')
    if(!card||card.archived&&!old)throw Error('เลือกบัตรเครดิตที่ใช้งานได้')
    if(command.remove&&!old)throw conflict()
    if(!command.remove){
      if(s.dueDate.slice(0,7)<s.billingMonth)throw Error('วันครบกำหนดต้องไม่ก่อนเดือนตัดรอบ')
      const recorded=sumMinor(data.entries.filter(e=>!e.deletedAt&&e.treatment==='cardPurchase'&&e.cardId===s.cardId&&e.billingMonth===s.billingMonth).map(e=>e.amountMinor))
      if(s.purchasesMinor<recorded)throw Error('ยอดซื้อในใบแจ้งยอดต้องไม่น้อยกว่ายอดซื้อที่บันทึกไว้')
      const total=statementTotal(s)
      if(total<=0||s.minimumMinor!==null&&s.minimumMinor>total||s.plannedPaymentMinor!==null&&s.plannedPaymentMinor>total)throw Error('ยอดใบแจ้งยอดหรือขั้นต่ำไม่ถูกต้อง')
      for(const c of s.covered){
        const e=events.get(c.occurrenceId)
        if(!e||e.cardId!==s.cardId||!e.ownerId||e.historical||e.cancelled||e.directPaid||e.coveredBy&&e.coveredBy!==s.id||e.date.slice(0,7)!==s.dueDate.slice(0,7)||e.amount!==c.amountMinor)throw Error('งวดที่เลือกไม่พร้อมรวมในใบแจ้งยอด')
      }
      for(const carry of s.carriedFrom){
        const source=events.get(carry.statementId)
        const already=old?.carriedFrom.find(c=>c.statementId===carry.statementId)?.amountMinor??0
        if(!source?.statement||source.cardId!==s.cardId||source.statement.billingMonth>=s.billingMonth||carry.amountMinor>source.remaining+already)throw Error('ยอดยกมาเกินยอดค้างของใบเดิมหรือไม่ใช่รอบก่อนหน้า')
      }
    }
    // Release old coverage/rollovers and claim new ones under the same guards.
    for(const id of new Set([...(old?.covered??[]),...(command.remove?[]:s.covered)].map(c=>c.occurrenceId))){const e=events.get(id);if(!e)throw conflict();touch(e)}
    for(const id of new Set([...(old?.carriedFrom??[]),...(command.remove?[]:s.carriedFrom)].map(c=>c.statementId))){const source=next.statements.find(s=>s.id===id);if(!source)throw conflict();statement(source);cycleGuard(source)}
    cycleGuard(s)
    if(command.remove){write('statements/'+s.id,old);next={...next,statements:next.statements.filter(v=>v.id!==s.id)}}
    else statement(s)
  }else if(command.kind==='paylater'){
    const method=ws.methods.items.find(m=>m.id===command.methodId&&m.kind==='paylater')
    if(!method||method.archived)throw Error('เลือกผู้ให้บริการ Pay Later ที่ใช้งานได้')
    if(!command.rows.length)throw Error('ไม่มียอดที่ต้องบันทึก')
    const months=command.rows.map(r=>r.billingMonth)
    if(new Set(months).size!==months.length)throw Error('เดือนซ้ำในรายการที่บันทึก')
    for(const row of command.rows){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.billingMonth)||!Number.isSafeInteger(row.amountMinor)||row.amountMinor<0)throw Error('ยอดหรือเดือนไม่ถูกต้อง')
      const id=paylaterBillId(command.methodId,row.billingMonth)
      const old=findPayLater(id)
      const event=events.get(id)
      const paid=event?.paid??0
      if(row.amountMinor<paid)throw Error(row.billingMonth+' มียอดชำระแล้ว '+paid+' จึงตั้งยอดบิลต่ำกว่านี้ไม่ได้')
      if(old&&old.amountMinor===row.amountMinor&&old.dueDate===row.dueDate&&old.note===(row.note??old.note))continue
      if(event&&event.remaining===0&&paid>0&&old&&row.amountMinor!==old.amountMinor&&!row.unlockPaid)throw Error(row.billingMonth+' ชำระครบแล้ว หากต้องการแก้ยอดให้ยืนยันก่อน')
      paylater(paylaterBillSchema.parse({...(old??auditNew()),id,methodId:command.methodId,billingMonth:row.billingMonth,dueDate:row.dueDate,amountMinor:row.amountMinor,note:row.note??old?.note??'',revision:old?.revision??1}))
    }
  }else if(command.kind==='split'){
    const {source,parts}=command
    if(parts.length<2||parts.length>20||parts[0].id!==source.id||new Set(parts.map(p=>p.id)).size!==parts.length||sumMinor(parts.map(p=>p.amountMinor))!==source.amountMinor)throw Error('ยอดแยกต้องรวมกันเท่ากับยอดเดิม')
    checkSource(source,source.paymentMethodId)
    const card=ws.methods.items.find(m=>m.id===source.cardId)?.card
    parts.forEach(({id,date,title,amountMinor},i)=>{
      if(date>today||!title.trim()||amountMinor<=0)throw Error('ตรวจสอบวันที่ ชื่อ และยอดแต่ละส่วน')
      if(source.cardId&&(!card||cardCycle(date,card).billingMonth!==source.billingMonth))throw Error('แยกได้เฉพาะในรอบบัตรเดียวกัน')
      const part={...source,...(i?auditNew():{}),id,date,title:title.trim(),amountMinor,month:date.slice(0,7),importKey:i?null:source.importKey}
      if(i){delete part.slipHash;delete part.slipTime}
      updateEntry(part,i?undefined:source)
    })
  }else if(command.kind==='attach'){
    const p=findPlan(command.planId)
    if(!p||p.revision!==command.revision||p.kind!=='installment'||p.terms.debtType==='loan')throw conflict()
    const id=p.terms.originTransactionId
    const old=id?data.entries.find(e=>e.id===id):command.source
    if(id&&(!old||old.revision!==command.entryRevision||old.id!==command.purchaseId||old.originPlanId!==p.id||old.treatment!=='installmentPurchase'||command.source))throw conflict()
    if(!id){
      if(data.entries.some(e=>e.originPlanId===p.id&&e.treatment==='installmentPurchase')||(!old&&data.entries.some(e=>e.id===command.purchaseId)))throw conflict()
      if(old){if(old.id!==command.purchaseId)throw conflict();checkSource(old,p.methodId)}
      plan({...p,terms:{...p.terms,originTransactionId:command.purchaseId}})
    }
    validateTrip(command.tripId,old)
    if(!id&&command.date>p.terms.rows[0].dueDate)throw Error('วันที่ซื้อต้องไม่หลังวันครบกำหนดงวดแรก')
    const price=id?old?.amountMinor:p.terms.principalMinor===null?command.amountMinor:p.terms.principalMinor+p.terms.downMinor
    if(!price||price!==command.amountMinor||command.date>today||!command.title.trim())throw Error('ตรวจสอบชื่อ วันที่ และราคาซื้อจริง')
    updateEntry(transactionSchema.parse({
      ...auditNew(),categoryId:p.categoryId,subcategoryId:p.subcategoryId,importKey:null,...old,
      id:command.purchaseId,title:command.title.trim(),date:command.date,month:command.date.slice(0,7),
      note:command.note,tripId:command.tripId,amountMinor:price,type:'expense',status:'settled',
      paymentMethodId:p.methodId,treatment:'installmentPurchase',originPlanId:p.id,planningRelevant:true,
      cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,deletedAt:null,
    }),old)
  }else if(command.kind==='origin'){
    const purchase=transactionFields.parse(command.purchase)
    const planValue=planSchema.parse(command.plan)
    if(planValue.kind!=='installment')throw Error('รายการต้นทางต้องสร้างแผนผ่อน')
    const existingPlan=findPlan(planValue.id),existingPurchase=data.entries.find(e=>e.id===command.purchaseId)
    if(existingPlan||(existingPurchase&&!command.source)){
      if(existingPlan&&existingPurchase&&existingPurchase.originPlanId===planValue.id&&existingPlan.kind==='installment'&&existingPlan.terms.originTransactionId===command.purchaseId)return {data,entries:[],writes:[]}
      throw Error('รายการนี้มีอยู่แล้ว กรุณาโหลดใหม่')
    }
    if(purchase.originPlanId!==planValue.id||planValue.terms.originTransactionId!==command.purchaseId)throw Error('การเชื่อมรายการกับแผนผ่อนไม่ถูกต้อง')
    if(purchase.treatment!=='installmentPurchase'&&purchase.treatment!=='loanProceeds')throw Error('รายการต้นทางไม่ถูกต้อง')
    const cat=ws.categories.items.find(c=>c.id===planValue.categoryId&&c.type==='expense')
    if(!cat||cat.archived)throw Error('เลือกหมวดรายจ่ายที่ใช้งานได้')
    if(planValue.methodId&&!ws.methods.items.some(m=>m.id===planValue.methodId&&!m.archived))throw Error('เลือกวิธีชำระที่ใช้งานได้')
    if(planValue.terms.rows.slice(0,planValue.terms.priorPaidCount).some(r=>r.dueDate>today))throw Error('งวดที่จ่ายแล้วต้องไม่อยู่ในอนาคต')
    if(planValue.terms.priorPaidCount&&command.downPayment)throw Error('เงินดาวน์อยู่ในประวัติเดิมแล้ว กรุณาเอาเครื่องหมายจ่ายเงินดาวน์ออก')
    validateTrip(purchase.tripId,command.source)
    if(command.source){
      if(command.source.id!==command.purchaseId||purchase.treatment!=='installmentPurchase')throw conflict()
      checkSource(command.source,planValue.methodId)
    }
    plan(planValue)
    updateEntry({...auditNew(),...purchase,importKey:command.source?.importKey??purchase.importKey,id:command.purchaseId,deletedAt:null},command.source)
    const created=buildOccurrences(next,ws,today)
    if(command.downPayment){
      const down=created.get(planValue.id+':down')
      if(!down||!planValue.terms.downMinor||command.downPayment.amount!==planValue.terms.downMinor)throw Error('ยอดเงินดาวน์ไม่ตรงกับแผน')
      applyPayment({kind:'payment',eventId:down.id,id:command.downPayment.id,amount:command.downPayment.amount,date:command.downPayment.date,methodId:command.downPayment.methodId},down)
    }
    if(command.feePayment){
      if(command.feePayment.amount<=0)throw Error('ค่าธรรมเนียมไม่ถูกต้อง')
      updateEntry({...auditNew(),id:command.feePayment.id,deletedAt:null,...transactionFields.parse({date:command.feePayment.date,month:command.feePayment.date.slice(0,7),title:'ค่าธรรมเนียม · '+planValue.name,type:'expense',amountMinor:command.feePayment.amount,status:'settled',categoryId:planValue.categoryId,subcategoryId:planValue.subcategoryId,paymentMethodId:command.feePayment.methodId,treatment:'ordinary',cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,originPlanId:planValue.id,planningRelevant:true,note:'',tripId:null,importKey:null})})
    }
  }else if(command.kind==='payOverdue'){
    const {payments,date,methodId}=command
    if(!payments.length||new Set(payments.map(p=>p.eventId)).size!==payments.length||new Set(payments.map(p=>p.id)).size!==payments.length)throw conflict()
    for(const payment of payments){
      const e=events.get(payment.eventId)
      if(!e||e.type!=='expense'||e.date>=today||e.cashRemaining!==payment.amount)throw conflict()
      applyOccurrenceChange({...payment,kind:'payment',date,methodId})
    }
  }else applyOccurrenceChange(command)

  function applyPayment(command:PaymentCommand,e:Occurrence){
    const {existing,edit,remove,amount,date,methodId}=command
    const old=edit??existing??e.pendingEntry
    if(edit&&(!e.payments.some(p=>p.id===edit.id&&p.revision===edit.revision)))throw conflict()
    if(existing&&(!matchingEntries(e,[existing]).length||amount!==existing.amountMinor||existing.status==='settled'&&(date!==existing.date||methodId!==existing.paymentMethodId)))throw Error('รายการเดิมไม่ตรงกับแผนหรือถูกเชื่อมแล้ว')
    if(remove&&!edit)throw Error('ไม่มีรายการชำระที่จะลบ')
    if(!remove&&(e.cancelled||!Number.isSafeInteger(amount)||amount<=0||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today))throw Error('ระบุยอดชำระและวันที่ไม่เกินวันนี้')
    if(!remove&&methodId&&!ws.methods.items.some(m=>m.id===methodId&&m.kind!=='credit'&&(!m.archived||old?.paymentMethodId===m.id)))throw Error('เลือกวิธีจ่ายเงินจริง')
    const max=e.remaining+(edit?.amountMinor??0)
    const target=e.paid-(edit?.amountMinor??0)+amount
    if(!remove&&command.finalize){
      if(!e.estimated||!['recurring','once','other','income'].includes(e.kind))throw Error('ปรับยอดจริงได้เฉพาะบิลประมาณการ')
      ensureAdjustment(e,{amountMinor:target,finalized:true})
    }else if(!remove&&amount>max)throw Error('ยอดชำระเกินยอดคงเหลือ')
    touch(e)
    if(remove&&edit){updateEntry({...edit,deletedAt:now,planningRelevant:false},edit)}
    else {
      const pending=e.pendingEntry
      if(pending?.replacesIncome&&(amount!==pending.amountMinor||!date.startsWith(pending.month)))throw Error('กรุณาแก้ยอดหรือวันที่ในรายการรับจ่าย แล้วรับเต็มยอดในเดือนเดิม')
      const source=old
      if(pending&&amount<pending.amountMinor){
        // Partial pending: preserve the original remainder, create one actual entry.
        updateEntry({...pending,amountMinor:pending.amountMinor-amount},pending)
      }
      const useOld=!(pending&&amount<pending.amountMinor)?source:undefined
      const fields:EntryFields=transactionFields.parse({date,month:date.slice(0,7),title:source?.title??e.name,type:e.type,amountMinor:amount,status:'settled',categoryId:e.categoryId,subcategoryId:e.subcategoryId,paymentMethodId:methodId,treatment:'ordinary',cardId:null,billingMonth:null,cardDue:null,occurrenceId:pending?null:e.id,planId:e.ownerId,statementId:e.statement?e.id:null,originPlanId:null,planningRelevant:!pending||!!pending.replacesIncome,...(pending?.replacesIncome?{replacesIncome:pending.replacesIncome}:{}),note:source?.note??'',tripId:source?.tripId??null,importKey:useOld?.importKey??null,...((command.slipHash||useOld?.slipHash)?{slipHash:command.slipHash??useOld?.slipHash}:{}),...((command.slipTime||useOld?.slipTime)?{slipTime:command.slipTime??useOld?.slipTime}:{})})
      updateEntry({...auditNew(),...fields,id:useOld?.id??command.id,deletedAt:null},useOld)
    }
  }
  // All references and totals must still be internally consistent before commit.
  buildOccurrences(next,ws,today)
  return {data:next,entries:changed,writes:[...writes.values()]}
}
export type ScenarioConversion={id:string;revision:number;convertedId:string}
export async function commitPlanning(uid:string,data:PlanningData,ws:Workspace,command:Command,conversion?:ScenarioConversion):Promise<PlanningResult>{
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('กรุณาเชื่อมต่ออินเทอร์เน็ต')
  const result=preparePlanning(data,ws,command)
  const db=ownerDb(uid),root='users/'+uid
  await runTransaction(db,async tx=>{
    const scenarioRef=conversion?doc(db,root+'/scenarios/'+conversion.id):null
    const scenarioSnap=scenarioRef?await tx.get(scenarioRef):null
    if(conversion&&scenarioSnap){
      if(!scenarioSnap.exists())throw Error('ไม่พบสถานการณ์ที่ต้องการสร้างรายการจริง')
      if(scenarioSnap.data()?.convertedId)throw Error('สถานการณ์นี้ถูกสร้างเป็นรายการจริงแล้ว')
      if(scenarioSnap.data()?.revision!==conversion.revision)throw Error('สถานการณ์ถูกเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่')
    }
    const tripId=command.kind==='attach'?command.tripId:command.kind==='origin'?command.purchase.tripId:null
    if(tripId&&result.entries.length&&(command.kind==='attach'||command.kind==='origin')){
      const master=await tx.get(doc(db,root+'/masters/trips'))
      measure('planning save',1,1)
      const previous=result.writes.find(w=>w.path==='transactions/'+command.purchaseId)?.previous
      const same=previous&&'tripId' in previous&&previous.tripId===tripId
      if(!tripsSchema.parse(master.data()).items.some(t=>t.id===tripId&&(same||!t.archived)))throw Error('ทริปไม่พร้อมใช้งาน กรุณาโหลดข้อมูลใหม่')
    }
    const snapshots=await Promise.all(result.writes.map(w=>tx.get(doc(db,root+'/'+w.path))))
    for(const write of result.writes){
      const match=/^adjustments\/(salary|extra):(\d{4}-\d{2})$/.exec(write.path)
      if(match)await incomeSlot(tx,db,root,match[1],match[2])
    }
    // Assumptions/master choices used by this mutation must still be current.
    const configs=await Promise.all([tx.get(doc(db,root+'/configs/finance')),tx.get(doc(db,root+'/masters/categories')),tx.get(doc(db,root+'/masters/paymentMethods'))])
    measure('planning save',result.writes.length+3,result.writes.length+3)
    if(configs.some((s,i)=>s.data()?.revision!==[ws.finance.revision,ws.categories.revision,ws.methods.revision][i]))throw conflict()
    for(const [i,w] of result.writes.entries()){
      const s=snapshots[i]
      if(s.exists()!==Boolean(w.previous)||s.exists()&&s.data()?.revision!==w.previous?.revision)throw conflict()
    }
    if(command.kind==='payment'&&command.slipHash){
      const target=result.entries.find(({entry})=>entry.slipHash===command.slipHash&&entry.status==='settled')
      if(!target||command.edit||command.remove||command.existing||target.entry.id!==command.id)throw Error('กรุณาตรวจสอบรายการชำระเดิม')
      await claimSlip(tx,db,uid,command.slipHash,target.entry.id)
    }
    for(const w of result.writes){
      const ref=doc(db,root+'/'+w.path)
      if(!w.next){tx.delete(ref);continue}
      const value={...w.next} as Record<string,unknown>
      delete value.id
      value.updatedAt=serverTimestamp()
      if(!w.previous)value.createdAt=serverTimestamp()
      if(w.path.startsWith('transactions/')&&w.next&&'deletedAt' in w.next&&w.next.deletedAt)value.deletedAt=serverTimestamp()
      if(w.previous){delete value.createdAt;tx.update(ref,value)}
      else tx.set(ref,value)
    }
    if(conversion&&scenarioRef&&scenarioSnap?.exists()){
      tx.update(scenarioRef,{convertedId:conversion.convertedId,revision:Number(scenarioSnap.data()?.revision??0)+1,updatedAt:serverTimestamp()})
    }
  })
  measure('planning save',0,0,result.writes.filter(w=>w.next).length,result.writes.filter(w=>!w.next).length)
  return {data:result.data,entries:result.entries}
}
