import { incomeSlot } from '../transactions/repository'
import { collection, doc, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, where, documentId } from 'firebase/firestore'
import type { QueryConstraint, QueryDocumentSnapshot } from 'firebase/firestore'
import { measure } from '../../lib/queryMetrics'
import { ownerDb } from '../../lib/firestore'
import { bangkokToday } from '../../lib/dates'
import { transactionSchema, transactionFields, sumMinor } from '../transactions/domain'
import type { Entry, EntryFields } from '../transactions/domain'
import { adjustmentSchema, auditNew, buildOccurrences, matchingEntries, planSchema, statementSchema, statementTotal } from './domain'
import type { Adjustment, Occurrence, Plan, PlanningData, Statement } from './domain'
import { financeSchema } from '../settings/schema'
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
  const [plans,adjustments,history]=await Promise.all([
    readAll(uid,'plans',[],signal),readAll(uid,'adjustments',[],signal),readAll(uid,'monthlyConfigs',[],signal),
  ])
  const statements=await readAll(uid,'statements',[],signal)
  const entries=await readAll(uid,'transactions',[where('planningRelevant','==',true)],signal)
  return {financeHistory:history.map(s=>financeSchema.parse(s.data())),plans:plans.map(s=>planSchema.parse({...s.data(),id:s.id})),statements:statements.map(s=>statementSchema.parse({...s.data(),id:s.id})),adjustments:adjustments.map(s=>adjustmentSchema.parse({...s.data(),occurrenceId:s.id})),entries:entries.map(s=>transactionSchema.parse({...s.data(),id:s.id}))}
}
type PaymentCommand={kind:'payment';eventId:string;id:string;amount:number;date:string;methodId:string|null;existing?:Entry;edit?:Entry;remove?:boolean;finalize?:boolean}
type AdjustmentCommand={kind:'adjust';eventId:string;due:string|null;amount:number|null;cancelled?:boolean}
type Command=
  | {kind:'plan';plan:Plan}
  | {kind:'statement';statement:Statement;remove?:boolean;create?:boolean}
  | AdjustmentCommand
  | PaymentCommand
  | {kind:'payOverdue';payments:Pick<PaymentCommand,'eventId'|'id'|'amount'>[];date:string;methodId:string|null}
export type PlanningCommand=Command
type ChangedEntry={entry:Entry;oldMonth?:string}
export type PlanningResult={data:PlanningData;entries:ChangedEntry[]}
type RecordValue=Plan|Statement|Adjustment|Entry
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
  function adjustment(a:Adjustment){const v=write('adjustments/'+a.occurrenceId,findAdjustment(a.occurrenceId),a) as Adjustment;next={...next,adjustments:replace(next.adjustments,v,a=>a.occurrenceId)}}
  function ensureAdjustment(e:Occurrence,patch:Partial<Adjustment>={}){
    const old=next.adjustments.find(a=>a.occurrenceId===e.id)
    adjustment(adjustmentSchema.parse({...auditNew(),occurrenceId:e.id,ownerId:e.ownerId,originalDueDate:e.date,originalAmountMinor:e.originalAmount,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:false,...(!e.ownerId&&!e.statement?{virtual:{name:e.name,type:e.type,categoryId:e.categoryId}}:{}),...old,...patch}))
  }
  function cycleGuard(s:Statement){
    const key='card-guard:'+s.id
    adjustment(findAdjustment(key)??{...auditNew(),occurrenceId:key,ownerId:s.cardId,originalDueDate:s.dueDate,originalAmountMinor:0,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:false})
  }
  function touch(e:Occurrence){
    if(e.ownerId){const p=next.plans.find(p=>p.id===e.ownerId);if(!p)throw conflict();plan(p)}
    else if(e.statement){const s=next.statements.find(s=>s.id===e.id);if(!s)throw conflict();statement(s);cycleGuard(s)}
    else if(!e.pendingEntry)ensureAdjustment(e, next.adjustments.some(a=>a.occurrenceId===e.id)?{}:{amountMinor:e.amount,virtual:{name:e.name,type:e.type,categoryId:e.categoryId}})
  }
  function updateEntry(e:Entry,old?:Entry){
    const v=write('transactions/'+e.id,old,transactionSchema.parse(e)) as Entry
    next={...next,entries:next.entries.filter(e=>e.id!==v.id)}
    if(v.planningRelevant&&!v.deletedAt)next.entries=[...next.entries,v]
    changed.push({entry:v,oldMonth:old?.month})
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
      const locked=[...events.values()].some(e=>e.ownerId===p.id&&(e.date<today||e.historical||e.payments.length||e.coveredBy||findAdjustment(e.id)))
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
      const fields:EntryFields=transactionFields.parse({date,month:date.slice(0,7),title:source?.title??e.name,type:e.type,amountMinor:amount,status:'settled',categoryId:e.categoryId,subcategoryId:e.subcategoryId,paymentMethodId:methodId,treatment:'ordinary',cardId:null,billingMonth:null,cardDue:null,occurrenceId:pending?null:e.id,planId:e.ownerId,statementId:e.statement?e.id:null,planningRelevant:!pending||!!pending.replacesIncome,...(pending?.replacesIncome?{replacesIncome:pending.replacesIncome}:{}),note:source?.note??'',tripId:source?.tripId??null,importKey:useOld?.importKey??null})
      updateEntry({...auditNew(),...fields,id:useOld?.id??command.id,deletedAt:null},useOld)
    }
  }
  // All references and totals must still be internally consistent before commit.
  buildOccurrences(next,ws,today)
  return {data:next,entries:changed,writes:[...writes.values()]}
}
export async function commitPlanning(uid:string,data:PlanningData,ws:Workspace,command:Command):Promise<PlanningResult>{
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('กรุณาเชื่อมต่ออินเทอร์เน็ต')
  const result=preparePlanning(data,ws,command)
  const db=ownerDb(uid),root='users/'+uid
  await runTransaction(db,async tx=>{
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
  })
  measure('planning save',0,0,result.writes.filter(w=>w.next).length,result.writes.filter(w=>!w.next).length)
  return {data:result.data,entries:result.entries}
}
