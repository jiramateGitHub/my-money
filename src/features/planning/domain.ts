import { z } from 'zod'
import { Timestamp } from 'firebase/firestore'
import { bangkokToday, dateAt, shiftMonth } from '../../lib/dates'
import { isoDate, sumMinor, cashTotals, normalizeTitle, linked } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
import type { Workspace, Finance } from '../settings/schema'

const id=z.string().regex(/^[A-Za-z0-9_-]+$/)
const key=z.string().min(1).max(300).refine(v=>!v.includes('/'))
const minor=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const audit={schemaVersion:z.literal(1),revision:z.number().int().positive(),createdAt:z.instanceof(Timestamp),updatedAt:z.instanceof(Timestamp)}
const rowSchema=z.object({ordinal:z.number().int().min(1).max(60),dueDate:isoDate,amountMinor:minor.positive(),principalMinor:minor.nullable(),interestMinor:minor.nullable(),feeMinor:minor.nullable()}).refine(r=>r.principalMinor===null||r.interestMinor===null||r.feeMinor===null||r.principalMinor+r.interestMinor+r.feeMinor===r.amountMinor,'ส่วนประกอบงวดไม่ตรงยอด')
const recurring=z.object({startDate:isoDate,endDate:isoDate.nullable(),intervalMonths:z.number().int().min(1).max(36),amountMinor:minor.positive(),estimated:z.boolean()}).refine(t=>!t.endDate||t.endDate>=t.startDate)
const once=z.object({dueDate:isoDate,amountMinor:minor.positive(),estimated:z.boolean()})
const installment=z.object({debtType:z.string().max(100),mode:z.enum(['zero','fixed','flat','reducing','custom']),principalMinor:minor.nullable(),downMinor:minor,rateScaled:z.number().int().min(0).max(1000000).nullable(),ratePeriod:z.enum(['year','month']).nullable(),explicitFeeMinor:minor.nullable(),priorPaidCount:z.number().int().min(0).max(60),confidence:z.enum(['confirmed','estimated']),rows:z.array(rowSchema).min(1).max(60),originTransactionId:id.nullable().optional(),feeSettlement:z.enum(['financed','withheld','paidNow']).nullable().optional(),feeIncludedInConfirmed:z.boolean().nullable().optional()}).refine(t=>t.priorPaidCount<=t.rows.length&&t.rows.every((r,i)=>r.ordinal===i+1&&(i===0||r.dueDate>t.rows[i-1].dueDate)),'ตารางงวดไม่ถูกต้อง')
const common={id,...audit,name:z.string().trim().min(1).max(120),categoryId:id,subcategoryId:id.nullable(),methodId:id.nullable(),provider:z.string().max(100),note:z.string().max(1000),status:z.enum(['active','paused','complete','cancelled']),inactiveFrom:isoDate.nullable()}
export const planSchema=z.discriminatedUnion('kind',[z.object({...common,kind:z.literal('recurring'),terms:recurring}),z.object({...common,kind:z.literal('once'),terms:once}),z.object({...common,kind:z.literal('installment'),terms:installment})])
export const statementSchema=z.object({id:key,...audit,cardId:id,billingMonth:month,dueDate:isoDate,purchasesMinor:minor,feesMinor:minor,openingBalanceMinor:minor,carriedFrom:z.array(z.object({statementId:key,amountMinor:minor.positive()})),minimumMinor:minor.nullable(),plannedPaymentMinor:minor.nullable(),covered:z.array(z.object({occurrenceId:key,amountMinor:minor.positive()})),note:z.string().max(1000)}).refine(s=>s.id===s.cardId+':'+s.billingMonth&&new Set(s.covered.map(c=>c.occurrenceId)).size===s.covered.length&&new Set(s.carriedFrom.map(c=>c.statementId)).size===s.carriedFrom.length&&s.carriedFrom.every(c=>c.statementId!==s.id)&&sumMinor(s.carriedFrom.map(c=>c.amountMinor))<=s.openingBalanceMinor,'ใบแจ้งยอดไม่ถูกต้อง')
export const paylaterBillSchema=z.object({id:key,...audit,methodId:id,billingMonth:month,dueDate:isoDate,amountMinor:minor,note:z.string().max(1000)}).refine(b=>b.id===b.methodId+':'+b.billingMonth&&b.dueDate.slice(0,7)>=b.billingMonth,'ยอดบิล Pay Later ไม่ถูกต้อง')
export const scenarioSchema=z.object({id,...audit,name:z.string().trim().min(1).max(120),kind:z.enum(['installment','cashAdvance','paylater','recurring','once','income','settlement']),payload:z.record(z.string(),z.unknown()),convertedId:z.string().nullable()})
export const adjustmentSchema=z.object({occurrenceId:key,...audit,ownerId:id.nullable(),originalDueDate:isoDate,originalAmountMinor:minor,amountMinor:minor.nullable(),rescheduledDate:isoDate.nullable(),finalized:z.boolean(),cancelled:z.boolean(),virtual:z.object({name:z.string(),type:z.enum(['income','expense']),categoryId:id}).optional()})
export type Plan=z.infer<typeof planSchema>
export type Statement=z.infer<typeof statementSchema>
export type PayLaterBill=z.infer<typeof paylaterBillSchema>
export type Scenario=z.infer<typeof scenarioSchema>
export type Adjustment=z.infer<typeof adjustmentSchema>
export type Installment=z.infer<typeof installment>
export type ScheduleRow=z.infer<typeof rowSchema>
export type PlanningData={plans:Plan[];statements:Statement[];adjustments:Adjustment[];entries:Entry[];financeHistory?:Finance[];paylaterBills?:PayLaterBill[]}
export function financeAt(current:Finance,history:Finance[],month:string):Finance|undefined{
  return [...history,current].filter(f=>f.effectiveMonth<=month).sort((a,b)=>a.effectiveMonth.localeCompare(b.effectiveMonth)).at(-1)
}
export const emptyPlanning=():PlanningData=>({plans:[],statements:[],adjustments:[],entries:[],paylaterBills:[]})
export const paylaterBillId=(methodId:string,billingMonth:string)=>methodId+':'+billingMonth
export function paylaterDueDate(billingMonth:string,dueDay:number){
  return dateAt(billingMonth,dueDay)
}
export function paylaterBillsOf(data:PlanningData){return data.paylaterBills??[]}
export const auditNew=()=>({schemaVersion:1 as const,revision:1,createdAt:Timestamp.now(),updatedAt:Timestamp.now()})
export type ScheduleInput={mode:Installment['mode'];amount:number;principal:number|null;down:number;count:number;first:string;rateScaled:number;ratePeriod:'year'|'month';fee:number;prior:number;custom?:ScheduleRow[];debtType:string}
export function makeSchedule(input:ScheduleInput,today=bangkokToday()):Installment{
  const {mode,count,first,down,rateScaled,ratePeriod,fee,prior,debtType}=input
  if(!Number.isSafeInteger(down)||down<0||!Number.isInteger(prior)||prior<0)throw Error('เงินดาวน์หรือจำนวนงวดไม่ถูกต้อง')
  let principal=input.principal
  let rows:ScheduleRow[]=[]
  if(mode==='custom'){
    rows=input.custom??[]
    if(rows.every(r=>r.principalMinor!==null)){
      const total=sumMinor(rows.map(r=>r.principalMinor!))
      if(principal!==null&&principal!==total)throw Error('เงินต้นไม่ตรงกับตาราง')
      principal=total
    }
  }else{
    if(!Number.isInteger(count)||count<1||count>60||!isoDate.safeParse(first).success||!Number.isSafeInteger(input.amount)||input.amount<=0)throw Error('ระบุยอด วันเริ่ม และจำนวนงวด 1–60')
    if(mode!=='fixed'){principal=input.amount-down;if(principal<count)throw Error('เงินต้นหลังหักดาวน์ต้องมากพอแบ่งทุกงวด')}
    if(principal!==null&&principal<0)throw Error('เงินต้นไม่ถูกต้อง')
    if(mode==='fixed'&&principal!==null&&principal>input.amount*count)throw Error('ยอดผ่อนรวมต่ำกว่าเงินต้น')
    if(!Number.isInteger(rateScaled)||rateScaled<0||rateScaled>1000000||!Number.isSafeInteger(fee)||fee<0)throw Error('ดอกเบี้ยหรือค่าธรรมเนียมไม่ถูกต้อง')
    const split=(total:number,i:number)=>Math.floor(total/count)+(i===count-1?total%count:0)
    const rate=rateScaled/1000000/(ratePeriod==='year'?12:1)
    let balance=principal??0
    const flatInterest=mode==='flat'?Math.round(balance*rate*count):0
    const payment=mode==='reducing'&&rate>0?Math.round(balance*rate/(1-Math.pow(1+rate,-count))):0
    for(let i=0;i<count;i++){
      let p:number|null=null,interest:number|null=null,f:number|null=null,amount=input.amount
      if(mode!=='fixed'){
        f=split(fee,i)
        interest=mode==='reducing'?Math.round(balance*rate):mode==='flat'?split(flatInterest,i):0
        p=mode==='reducing'&&rate>0?(i===count-1?balance:Math.min(balance,Math.max(0,payment-interest))):split(principal!,i)
        balance-=p
        amount=sumMinor([p,interest,f])
      }
      rows.push({ordinal:i+1,dueDate:dateAt(shiftMonth(first.slice(0,7),i),Number(first.slice(-2))),amountMinor:amount,principalMinor:p,interestMinor:interest,feeMinor:f})
    }
  }
  if(prior>rows.length||rows.slice(0,prior).some(r=>r.dueDate>today))throw Error('งวดที่จ่ายแล้วต้องไม่อยู่ในอนาคต')
  if(principal!==null&&sumMinor(rows.map(r=>r.amountMinor))<principal)throw Error('ยอดผ่อนรวมต่ำกว่าเงินต้น')
  return installment.parse({debtType,mode,principalMinor:principal,downMinor:down,rateScaled:mode==='flat'||mode==='reducing'?rateScaled:null,ratePeriod:mode==='flat'||mode==='reducing'?ratePeriod:null,explicitFeeMinor:fee||null,priorPaidCount:prior,confidence:mode==='fixed'||mode==='custom'?'confirmed':'estimated',rows})
}
export type Occurrence={id:string;ownerId:string|null;kind:'recurring'|'once'|'installment'|'down'|'statement'|'estimate'|'pending'|'income'|'other'|'paylater';name:string;type:'income'|'expense';date:string;due:string;amount:number;originalAmount:number;categoryId:string;subcategoryId:string|null;methodId:string|null;estimated:boolean;historical:boolean;cancelled:boolean;paid:number;directPaid:number;cardPaid:number;remaining:number;cashRemaining:number;coveredBy:string|null;payments:Entry[];pendingEntry?:Entry;cardId?:string;billingMonth?:string;statement?:Statement;paylater?:PayLaterBill;row?:ScheduleRow;rolled:number}
const activeEntries=(data:PlanningData)=>data.entries.filter(e=>!e.deletedAt)
export const statementTotal=(s:Statement)=>sumMinor([s.purchasesMinor,s.feesMinor,s.openingBalanceMinor,...s.covered.map(c=>c.amountMinor)])
export function buildOccurrences(data:PlanningData,ws:Workspace,today=bangkokToday(),through=shiftMonth(today.slice(0,7),97)):Map<string,Occurrence>{
  through=[through,...data.statements.map(s=>s.dueDate.slice(0,7)),...paylaterBillsOf(data).map(b=>b.dueDate.slice(0,7)),...data.adjustments.map(a=>a.originalDueDate.slice(0,7)),...data.entries.filter(e=>e.occurrenceId).map(e=>e.date.slice(0,7))].sort().at(-1)!
  const all=new Map<string,Occurrence>(), adjustments=new Map(data.adjustments.map(a=>[a.occurrenceId,a]))
  const entries=activeEntries(data)
  // Only an explicit replacement suppresses a recurring assumption. Pending entries
  // still produce their own occurrence, settled entries flow through cashTotals.
  const replaced=new Set(entries.filter(e=>e.replacesIncome).map(e=>e.replacesIncome+':'+e.month))
  const payments=new Map<string,Entry[]>()
  for(const e of entries){if(e.occurrenceId&&e.status==='settled'&&e.date<=today){const list=payments.get(e.occurrenceId)??[];list.push(e);payments.set(e.occurrenceId,list)}}
  type Seed=Pick<Occurrence,'id'|'kind'|'name'|'date'|'amount'|'categoryId'> & Partial<Occurrence>
  function add(seed:Seed){
    const a=adjustments.get(seed.id)
    const event:Occurrence={ownerId:null,type:'expense',subcategoryId:null,methodId:null,estimated:false,historical:false,cancelled:false,coveredBy:null,cardPaid:0,rolled:0,...seed,due:a?.rescheduledDate??seed.date,originalAmount:a?.originalAmountMinor??seed.amount,amount:a?.amountMinor??seed.amount,paid:0,directPaid:0,remaining:0,cashRemaining:0,payments:payments.get(seed.id)??[]}
    if(a?.finalized)event.estimated=false
    if(a?.cancelled)event.cancelled=true
    event.directPaid=sumMinor(event.payments.map(e=>e.amountMinor))
    all.set(event.id,event)
  }
  for(const p of data.plans){
    const base={ownerId:p.id,name:p.name,categoryId:p.categoryId,subcategoryId:p.subcategoryId,methodId:p.methodId,cardId:ws.methods.items.some(m=>m.id===p.methodId&&m.kind==='credit')?p.methodId!:undefined}
    const inactive=(date:string)=>p.status!=='active'&&(!p.inactiveFrom||date>=p.inactiveFrom)
    if(p.kind==='recurring'){
      const t=p.terms
      for(let m=t.startDate.slice(0,7);m<=through&&m<='9999-12';m=shiftMonth(m,t.intervalMonths)){
        const date=dateAt(m,Number(t.startDate.slice(-2)))
        if(t.endDate&&date>t.endDate)break
        add({...base,id:p.id+':'+date,kind:p.kind,date,amount:t.amountMinor,estimated:t.estimated,cancelled:inactive(date)})
      }
    }else if(p.kind==='once')add({...base,id:p.id,kind:p.kind,date:p.terms.dueDate,amount:p.terms.amountMinor,estimated:p.terms.estimated,cancelled:inactive(p.terms.dueDate)})
    else{
      for(const row of p.terms.rows)add({...base,id:p.id+':'+row.ordinal,kind:'installment',date:row.dueDate,amount:row.amountMinor,estimated:p.terms.confidence==='estimated',historical:row.ordinal<=p.terms.priorPaidCount,cancelled:inactive(row.dueDate),row})
      if(p.terms.downMinor)add({...base,cardId:undefined,id:p.id+':down',kind:'down',name:'เงินดาวน์ · '+p.name,date:p.terms.rows[0].dueDate,amount:p.terms.downMinor,historical:p.terms.priorPaidCount>0,cancelled:inactive(p.terms.rows[0].dueDate)})
    }
  }
  const history=data.financeHistory??[]
  const firstMonth=[ws.finance.effectiveMonth,...history.map(f=>f.effectiveMonth)].sort()[0]
  for(let m=firstMonth;m<=through&&m<='9999-12';m=shiftMonth(m,1)){
    const finance=financeAt(ws.finance,history,m)
    if(!finance)continue
    for(const [role,name,amount,day,categoryId] of [['salary','เงินเดือนตามแผน',finance.salaryMinor,finance.salaryDay,finance.salaryCategoryId],['extra','รายได้ประจำอื่น',finance.extraMinor,finance.extraDay,finance.extraCategoryId]] as const){
      if(replaced.has(role+':'+m))continue
      if(amount||payments.has(role+':'+m)||adjustments.has(role+':'+m))add({id:role+':'+m,kind:'income',name,type:'income',date:dateAt(m,day),amount,categoryId})
    }
    const other=ws.categories.items.find(c=>c.purpose==='other'&&!c.archived)
    if((finance.otherMinor||adjustments.has('other:'+m))&&other)add({id:'other:'+m,kind:'other',name:'รายจ่ายอื่นตามแผน',date:dateAt(m,31),amount:finance.otherMinor,categoryId:other.id,estimated:true})
    for(const a of finance.additions.filter(a=>a.date.startsWith(m)))add({id:'bonus:'+a.id,kind:'income',name:a.name,type:'income',date:a.date,amount:a.amountMinor,categoryId:a.categoryId})
  }
  // Preserve finalized/linked virtual assumptions after settings change.
  for(const a of data.adjustments){if(!replaced.has(a.occurrenceId)&&!all.has(a.occurrenceId)&&!a.ownerId&&!a.occurrenceId.startsWith('card-guard:')){
    const entry=payments.get(a.occurrenceId)?.[0]
    const meta=a.virtual??(entry?{type:entry.type,name:entry.title,categoryId:entry.categoryId}:undefined)
    if(meta)add({id:a.occurrenceId,kind:meta.type==='income'?'income':'other',type:meta.type,name:meta.name,date:a.originalDueDate,amount:a.originalAmountMinor,categoryId:meta.categoryId})
  }}
  const credit=ws.categories.items.find(c=>c.purpose==='credit'&&!c.archived)?.id??'credit'
  const groups=new Map<string,{cardId:string;billingMonth:string;due:string;amount:number}>()
  for(const e of entries)if(e.treatment==='cardPurchase'&&e.status==='settled'&&e.cardId&&e.billingMonth&&e.cardDue){
    const id=e.cardId+':'+e.billingMonth,g=groups.get(id)
    groups.set(id,{cardId:e.cardId,billingMonth:e.billingMonth,due:e.cardDue,amount:sumMinor([g?.amount??0,e.amountMinor])})
  }
  for(const s of data.statements){
    add({id:s.id,ownerId:null,kind:'statement',name:(ws.methods.items.find(m=>m.id===s.cardId)?.name??s.cardId)+' · ใบแจ้งยอด',date:s.dueDate,amount:statementTotal(s),categoryId:credit,cardId:s.cardId,billingMonth:s.billingMonth,statement:s})
    for(const c of s.covered){
      const event=all.get(c.occurrenceId)
      if(!event||event.coveredBy)throw Error('ใบแจ้งยอดอ้างถึงงวดที่ไม่ถูกต้องหรือซ้ำ')
      event.coveredBy=s.id;event.cancelled=false
    }
  }
  for(const [id,g] of groups)if(!data.statements.some(s=>s.id===id))add({id,kind:'estimate',name:(ws.methods.items.find(m=>m.id===g.cardId)?.name??g.cardId)+' · ยอดซื้อรอใบแจ้งยอด',date:g.due,amount:g.amount,categoryId:credit,cardId:g.cardId,billingMonth:g.billingMonth,estimated:true})
  const paylaterCategory=ws.categories.items.find(c=>c.purpose==='other'&&!c.archived)?.id??'other'
  for(const bill of paylaterBillsOf(data)){
    const method=ws.methods.items.find(m=>m.id===bill.methodId)
    add({id:bill.id,ownerId:null,kind:'paylater',name:(method?.name??bill.methodId)+' · ยอดบิลรายเดือน',date:bill.dueDate,amount:bill.amountMinor,categoryId:paylaterCategory,methodId:bill.methodId,billingMonth:bill.billingMonth,paylater:bill})
  }
  for(const e of entries)if(e.status==='pending'&&!e.occurrenceId)add({id:'pending:'+e.id,kind:'pending',name:e.title,type:e.type,date:e.date,amount:e.amountMinor,categoryId:e.categoryId,subcategoryId:e.subcategoryId,methodId:e.paymentMethodId,pendingEntry:e,estimated:true})
  // Rollover is not cash. Allocate downstream cash to source components, newest first.
  const statements=[...data.statements].sort((a,b)=>b.billingMonth.localeCompare(a.billingMonth)||b.id.localeCompare(a.id))
  const inherited=new Map<string,number>()
  for(const s of statements){
    const event=all.get(s.id)!
    let available=sumMinor([event.directPaid,inherited.get(s.id)??0])
    for(const c of s.covered){
      const source=all.get(c.occurrenceId)!
      const allocation=Math.min(c.amountMinor,available)
      source.cardPaid=allocation;available-=allocation
    }
    available=Math.max(0,available-s.feesMinor-s.purchasesMinor)
    for(const carry of s.carriedFrom){
      const source=all.get(carry.statementId)
      if(!source?.statement||source.statement.cardId!==s.cardId||source.statement.billingMonth>=s.billingMonth)throw Error('ยอดยกมาจากใบแจ้งยอดไม่ถูกต้อง')
      source.rolled=sumMinor([source.rolled,carry.amountMinor])
      const allocated=Math.min(available,carry.amountMinor)
      inherited.set(source.id,sumMinor([inherited.get(source.id)??0,allocated]));available-=allocated
    }
  }
  for(const e of all.values()){
    e.paid=e.historical?e.amount:sumMinor([e.directPaid,e.cardPaid])
    if(e.kind==='statement'&&e.directPaid+e.rolled>e.amount)throw Error('ยอดชำระและยอดยกมาของใบแจ้งยอดเกินยอดจริง')
    e.remaining=Math.max(0,e.amount-e.paid-e.rolled)
    if(e.historical||e.paid>=e.amount)e.cancelled=false
    e.cashRemaining=e.cancelled||e.coveredBy?0:e.remaining
  }
  return all
}
export function dueFor(events:Map<string,Occurrence>,month:string,today=bangkokToday()){
  return [...events.values()].filter(e=>e.type==='expense'&&!e.cancelled&&!e.coveredBy&&(e.due.startsWith(month)||month===today.slice(0,7)&&e.cashRemaining>0&&e.due<month+'-01')).sort((a,b)=>a.due.localeCompare(b.due)||a.name.localeCompare(b.name,'th'))
}
export function planLocked(plan:Plan,events:Map<string,Occurrence>,data:PlanningData,today:string){
  // The linked purchase and its proceeds/fees must remain consistent with the contract.
  return Boolean(plan.kind==='installment'&&plan.terms.originTransactionId)||
    data.entries.some(e=>e.originPlanId===plan.id&&!e.deletedAt)||
    [...events.values()].some(e=>e.ownerId===plan.id&&(e.date<today||e.historical||e.payments.length||e.coveredBy||data.adjustments.some(a=>a.occurrenceId===e.id)))
}
export function planStatus(plan:Plan,events:Map<string,Occurrence>):Plan['status']{
  if(plan.status!=='active')return plan.status
  if(plan.kind==='recurring'&&!plan.terms.endDate)return 'active'
  const rows=[...events.values()].filter(e=>e.ownerId===plan.id)
  return rows.length&&rows.every(e=>e.remaining===0||e.cancelled)?'complete':'active'
}
export function stateLabel(e:Occurrence,today=bangkokToday()){
  return e.cancelled?'ยกเลิก':!e.remaining?'ครบแล้ว':e.coveredBy?'รวมในใบแจ้งยอด':e.paid?'จ่ายบางส่วน':e.date<today&&e.type==='expense'?'เกินกำหนด':'รอชำระ'
}
export function matchingEntries(event:Occurrence,entries:Entry[]){
  return entries.filter(e=>!e.deletedAt&&!linked(e)&&!e.replacesIncome&&e.type===event.type&&e.treatment==='ordinary'&&e.categoryId===event.categoryId&&e.id!==event.pendingEntry?.id).sort((a,b)=>Number(normalizeTitle(b.title)===normalizeTitle(event.name))-Number(normalizeTitle(a.title)===normalizeTitle(event.name))||Math.abs(a.amountMinor-event.remaining)-Math.abs(b.amountMinor-event.remaining))
}
export function mergeEntries(...groups:Entry[][]):Entry[]{
  const rows=new Map<string,Entry>()
  for(const e of groups.flat()){const prior=rows.get(e.id);if(!prior||e.revision>=prior.revision)rows.set(e.id,e)}
  return [...rows.values()].filter(e=>!e.deletedAt)
}
export function forecastSlices(events:Map<string,Occurrence>,today:string){
  const current=today.slice(0,7)
  return [...events.values()].filter(e=>e.cashRemaining>0).flatMap(e=>{
    const month=e.due.slice(0,7)
    if(e.type==='income'&&!e.pendingEntry&&month<current)return []
    const placement=month<current?current:month
    const planned=e.statement?.plannedPaymentMinor
    // Intent only: the deferred amount remains a liability, never an actual rollover.
    if(e.statement&&planned!=null){
      const first=Math.min(e.cashRemaining,Math.max(0,planned-e.directPaid))
      return [{event:e,month:placement,amount:first,deferred:false},{event:e,month:shiftMonth(month,1)<current?current:shiftMonth(month,1),amount:e.cashRemaining-first,deferred:true}].filter(s=>s.amount>0)
    }
    return [{event:e,month:placement,amount:e.cashRemaining,deferred:false}]
  })
}
export function forecastPreview(events:Map<string,Occurrence>,entries:Entry[],finance:Finance,today:string,count:number,history:Finance[]=[]){
  const all=mergeEntries(entries),slices=forecastSlices(events,today)
  return Array.from({length:count},(_,i)=>{
    const month=shiftMonth(today.slice(0,7),i),actual=all.filter(e=>e.month===month)
    const config=financeAt(finance,history,month)
    const assumptions=config??{...finance,livingMinor:0,categoryBudgets:{}}
    const totals=cashTotals(actual,today)
    const due=slices.filter(s=>s.month===month)
    const ordinary=actual.filter(e=>e.status==='settled'&&e.date<=today&&e.type==='expense'&&!linked(e)&&e.treatment==='ordinary').map(e=>({categoryId:e.categoryId,amount:e.amountMinor}))
    ordinary.push(...due.filter(s=>s.event.pendingEntry&&!s.event.pendingEntry.originPlanId&&s.event.type==='expense').map(s=>({categoryId:s.event.categoryId,amount:s.amount})))
    const limits=Object.entries(assumptions.categoryBudgets),assigned=sumMinor(limits.map(([,v])=>v))
    const budgets=limits.map(([id,limit])=>{const used=sumMinor(ordinary.filter(e=>e.categoryId===id).map(e=>e.amount));return {id,limit,used,remaining:Math.max(0,limit-used)}})
    const otherLimit=assumptions.livingMinor-assigned,otherUsed=sumMinor(ordinary.filter(e=>!Object.hasOwn(assumptions.categoryBudgets,e.categoryId)).map(e=>e.amount))
    const living=sumMinor([Math.max(0,otherLimit-otherUsed),...budgets.map(b=>b.remaining)])
    const expectedIncome=sumMinor(due.filter(s=>s.event.type==='income').map(s=>s.amount))
    const scheduledOut=sumMinor(due.filter(s=>s.event.type==='expense').map(s=>s.amount))
    const income=sumMinor([totals.actualEarned,expectedIncome]),out=sumMinor([totals.cashOut,scheduledOut,living])
    const settled=actual.filter(e=>!e.deletedAt&&e.status==='settled'&&e.date<=today)
    return {month,settled,income,out,remaining:income-out,assumptionsKnown:!!config,target:config?.targetMinor??null,actualIncome:totals.actualEarned,actualOut:totals.cashOut,financing:totals.cashIn-totals.actualEarned,expectedIncome,scheduledOut,living,budgetLimit:assumptions.livingMinor,budgetUsed:sumMinor(ordinary.map(e=>e.amount)),budgets,otherBudget:{limit:otherLimit,used:otherUsed,remaining:Math.max(0,otherLimit-otherUsed)},due}
  })
}
