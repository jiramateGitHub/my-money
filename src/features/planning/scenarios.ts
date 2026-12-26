import { collection, doc, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, documentId } from 'firebase/firestore'
import type { QueryDocumentSnapshot } from 'firebase/firestore'
import { measure } from '../../lib/queryMetrics'
import { ownerDb } from '../../lib/firestore'
import { auditNew, emptyPlanning, scenarioSchema } from './domain'
import { z } from 'zod'
import { isoDate, sumMinor } from '../transactions/domain'
import { originFromScenario,originTerms } from './originForm'
import type { Occurrence, Plan, PlanningData, Scenario } from './domain'
import { cashAdvanceReceived } from './origin'

export const scenariosKey=(uid:string)=>['uid',uid,'scenarios'] as const

export async function loadScenarios(uid:string,signal?:AbortSignal):Promise<Scenario[]>{
  const ref=collection(ownerDb(uid),'users',uid,'scenarios')
  const rows:Scenario[]=[]
  let cursor:QueryDocumentSnapshot|undefined
  while(true){
    signal?.throwIfAborted()
    const page=await getDocsFromServer(query(ref,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(200)))
    measure('scenarios',1,Math.max(1,page.size))
    rows.push(...page.docs.map(s=>scenarioSchema.parse({...s.data(),id:s.id})))
    if(page.size<200)return rows
    cursor=page.docs.at(-1)
  }
}

export async function saveScenario(uid:string,scenario:Scenario){
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('กรุณาเชื่อมต่ออินเทอร์เน็ต')
  const value=validatedScenario(scenario)
  const db=ownerDb(uid),ref=doc(db,'users/'+uid+'/scenarios/'+value.id)
  const saved=await runTransaction(db,async tx=>{
    const snapshot=await tx.get(ref)
    measure('scenario save',1,1)
    if(snapshot.exists()&&snapshot.data()?.revision!==scenario.revision)throw Error('สถานการณ์ถูกเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่')
    if(snapshot.exists()&&snapshot.data()?.convertedId)throw Error('สร้างรายการจริงแล้ว')
    const next={...value,revision:(snapshot.exists()?Number(snapshot.data()?.revision??0):0)+1}
    const payload={...next} as Record<string,unknown>
    delete payload.id
    payload.updatedAt=serverTimestamp()
    if(!snapshot.exists())payload.createdAt=serverTimestamp()
    if(snapshot.exists())delete payload.createdAt
    if(snapshot.exists())tx.update(ref,payload)
    else tx.set(ref,payload)
    return next
  })
  measure('scenario save',0,0,1)
  return saved
}

export async function deleteScenario(uid:string,id:string,revision:number){
  const db=ownerDb(uid),ref=doc(db,'users/'+uid+'/scenarios/'+id)
  await runTransaction(db,async tx=>{
    const snapshot=await tx.get(ref)
    if(!snapshot.exists()||snapshot.data()?.revision!==revision)throw Error('สถานการณ์ถูกเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่')
    tx.delete(ref)
  })
}

const positive=z.number().int().positive().safe()
const nonnegative=z.number().int().nonnegative().safe()
const facility=z.object({
  mode:z.enum(['zero','flat','reducing','fixed','custom']),first:isoDate,date:isoDate.optional(),
  fee:nonnegative.optional(),down:nonnegative.optional(),count:z.number().int().min(1).max(60).optional(),
  rateScaled:nonnegative.optional(),ratePeriod:z.enum(['month','year']).optional(),
  feeSettlement:z.enum(['financed','paidNow','withheld']).optional(),
  purchaseAmount:positive.optional(),amount:positive.optional(),installmentAmount:positive.optional()
})
const amountOnDate=z.object({amountMinor:positive,date:isoDate})
const payloads={
  cashAdvance:facility,installment:facility,once:amountOnDate,recurring:amountOnDate,income:amountOnDate,
  paylater:z.object({methodId:z.string().min(1),amountMinor:positive,billingMonth:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),dueDate:isoDate}),
  settlement:z.object({date:isoDate,planId:z.string().min(1),payoffMinor:positive,feeMinor:nonnegative.optional()})
}

export function validatedScenario(input:Scenario){
  const payload=Object.fromEntries(Object.entries(input.payload).filter(([,v])=>v!==undefined))
  const scenario=scenarioSchema.parse({...input,payload})
  if(!payloads[scenario.kind].safeParse(payload).success)throw Error('ข้อมูลสถานการณ์ไม่ครบ กรุณาตรวจสอบจำนวนเงินและวันที่')
  if(scenario.kind==='cashAdvance'||scenario.kind==='installment'){
    if(!(payload.purchaseAmount??payload.amount))throw Error('ระบุจำนวนเงิน')
    scenarioPlan(scenario)
    scenarioProceeds(scenario)
  }
  return scenario
}

export function scenarioPlan(scenario:Scenario):Plan|null{
  if(scenario.kind!=='installment'&&scenario.kind!=='cashAdvance')return null
  const form=originFromScenario(scenario)
  const terms=originTerms(form,scenario.kind==='cashAdvance'?'cashAdvance':'installmentPurchase')
  return {...auditNew(),id:'scenario-'+scenario.id,kind:'installment',name:scenario.name,categoryId:form.categoryId||'shopping',subcategoryId:form.subcategoryId||null,methodId:form.methodId||null,provider:'',note:'',status:'active',inactiveFrom:null,terms}
}

export function scenarioProceeds(scenario:Scenario){
  if(scenario.kind!=='cashAdvance')return 0
  const amount=Number(scenario.payload.purchaseAmount??scenario.payload.amount??0)
  const fee=Number(scenario.payload.fee??0)
  const settlement=(scenario.payload.feeSettlement as 'financed'|'withheld'|'paidNow')??'withheld'
  return cashAdvanceReceived(amount,fee,settlement)-(settlement==='paidNow'?fee:0)
}

export function applyScenario(data:PlanningData,scenario:Scenario|null,events?:Map<string,Occurrence>,today?:string):PlanningData{
  if(!scenario)return data
  if(!payloads[scenario.kind].safeParse(scenario.payload).success)return data
  const plan=scenarioPlan(scenario)
  if(plan){
    const proceeds=scenarioProceeds(scenario)
    if(plan.kind!=='installment')return data
    const firstDue=plan.terms.rows[0].dueDate
    const date=String(scenario.payload.date??firstDue)
    const adjustments=[...data.adjustments]
    if(plan.terms.downMinor&&scenario.payload.downPaid!==false){
      adjustments.push({...auditNew(),occurrenceId:plan.id+':down',ownerId:plan.id,originalDueDate:firstDue,originalAmountMinor:plan.terms.downMinor,amountMinor:null,rescheduledDate:date,finalized:false,cancelled:false})
    }
    const plans=[...data.plans,plan]
    if(scenario.kind==='installment'&&scenario.payload.feeSettlement==='paidNow'&&plan.terms.explicitFeeMinor){
      plans.push({...plan,id:plan.id+'-fee',kind:'once',terms:{dueDate:date,amountMinor:plan.terms.explicitFeeMinor,estimated:false}})
    }
    const entries=scenario.kind==='cashAdvance'&&proceeds>0? [...data.entries,{...auditNew(),id:'scenario-'+scenario.id,date:String(scenario.payload.date??firstDue),month:String(scenario.payload.date??firstDue).slice(0,7),title:scenario.name,type:'income' as const,amountMinor:proceeds,status:'settled' as const,categoryId:'extra',subcategoryId:null,paymentMethodId:null,treatment:'loanProceeds' as const,cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,originPlanId:plan.id,planningRelevant:true,note:'',tripId:null,importKey:null,deletedAt:null}]:data.entries
    return {...data,plans,adjustments,entries}
  }
  if(scenario.kind==='paylater'){
    const methodId=String(scenario.payload.methodId??'')
    const billingMonth=String(scenario.payload.billingMonth??'')
    const amountMinor=Number(scenario.payload.amountMinor??0)
    const dueDate=String(scenario.payload.dueDate??billingMonth+'-25')
    if(!methodId||!billingMonth||!Number.isSafeInteger(amountMinor)||amountMinor<0)return data
    const id=methodId+':'+billingMonth
    const existing=(data.paylaterBills??[]).find(b=>b.id===id)
    const bill={...(existing??auditNew()),id,methodId,billingMonth,dueDate,amountMinor:existing?existing.amountMinor+amountMinor:amountMinor,note:''}
    return {...data,paylaterBills:[...(data.paylaterBills??[]).filter(b=>b.id!==id),bill]}
  }
  if(scenario.kind==='income'){
    const amountMinor=Number(scenario.payload.amountMinor??scenario.payload.amount??0)
    const date=String(scenario.payload.date??'')
    if(!date||amountMinor<=0)return data
    const entry={...auditNew(),id:'scenario-'+scenario.id,date,month:date.slice(0,7),title:scenario.name,type:'income' as const,amountMinor,status:'pending' as const,categoryId:String(scenario.payload.categoryId??'extra'),subcategoryId:null,paymentMethodId:null,treatment:'ordinary' as const,cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,originPlanId:null,planningRelevant:true,note:'',tripId:null,importKey:null,deletedAt:null}
    return {...data,entries:[...data.entries,entry]}
  }
  if(scenario.kind==='settlement'){
    const planId=String(scenario.payload.planId??'')
    const payoff=Number(scenario.payload.payoffMinor??0)
    const date=String(scenario.payload.date??'')
    if(!planId||!date||!Number.isSafeInteger(payoff)||payoff<=0)return data
    const adjustments=[...data.adjustments]
    if(!events)throw Error('ต้องโหลดภาระคงเหลือก่อนจำลองปิดหนี้')
    if(today&&date<today)throw Error('เลือกวันที่ปิดหนี้ตั้งแต่วันนี้เป็นต้นไป')
    const eligible=[...events.values()].filter(e=>e.ownerId===planId&&e.kind==='installment'&&e.cashRemaining>0&&
      !e.coveredBy&&!e.historical&&!e.cancelled&&(e.due>=date||!!today&&e.due<=today))
    if(!eligible.length)throw Error('ไม่มีงวดคงเหลือที่ปิดได้ในวันที่เลือก')
    for(const e of eligible){
      const index=adjustments.findIndex(a=>a.occurrenceId===e.id)
      if(index>=0)adjustments[index]={...adjustments[index],cancelled:true}
      else adjustments.push({...auditNew(),occurrenceId:e.id,ownerId:planId,originalDueDate:e.date,originalAmountMinor:e.amount,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:true})
    }
    const fee=Number(scenario.payload.feeMinor??0)
    const outflow=sumMinor([payoff,fee])
    const entry={...auditNew(),id:'scenario-settle-'+scenario.id,date,month:date.slice(0,7),title:scenario.name,type:'expense' as const,amountMinor:outflow,status:'pending' as const,categoryId:String(scenario.payload.categoryId??'other'),subcategoryId:null,paymentMethodId:null,treatment:'ordinary' as const,cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,originPlanId:planId,planningRelevant:true,note:'จำลองปิดหนี้',tripId:null,importKey:null,deletedAt:null}
    return {...data,adjustments,entries:[...data.entries,entry]}
  }
  if(scenario.kind==='recurring'||scenario.kind==='once'){
    const amountMinor=Number(scenario.payload.amountMinor??0)
    const date=String(scenario.payload.date??'')
    if(!date||amountMinor<=0)return data
    const plan:Plan=scenario.kind==='once'
      ?{...auditNew(),id:'scenario-'+scenario.id,kind:'once',name:scenario.name,categoryId:String(scenario.payload.categoryId??'other'),subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{dueDate:date,amountMinor,estimated:false}}
      :{...auditNew(),id:'scenario-'+scenario.id,kind:'recurring',name:scenario.name,categoryId:String(scenario.payload.categoryId??'other'),subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{startDate:date,endDate:null,intervalMonths:1,amountMinor,estimated:false}}
    return {...data,plans:[...data.plans,plan]}
  }
  return data
}

export function isolatedPlanning(data:PlanningData=emptyPlanning()){return data}
