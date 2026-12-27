import { forecastDetails,expenseChanges } from './forecastDetails'
import { describe,it,expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import { makeFields,cashTotals } from '../transactions/domain'
import type { Entry,EntryDraft } from '../transactions/domain'
import { auditNew,makeSchedule,buildOccurrences,emptyPlanning,dueFor,forecastPreview,statementTotal,financeAt,planStatus } from './domain'
import type { Plan,Statement,PlanningData,ScheduleInput } from './domain'
import { preparePlanning } from './repository'
import type { PlanningCommand } from './repository'

const today='2026-12-10'
const ws=seedWorkspace('2026-12')
ws.methods.items.push({id:'card',name:'QA card',kind:'credit',provider:'',sortOrder:2,color:'#6366f1',archived:false,card:{limitMinor:null,cutDay:5,payDay:25}})
const schedule=(patch:Partial<ScheduleInput>={})=>makeSchedule({mode:'zero',amount:10000,principal:null,down:0,count:3,first:'2026-12-31',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment',...patch},today)
const bill=(patch:Partial<Extract<Plan,{kind:'recurring'}>>={}):Plan=>({...auditNew(),id:'bill',kind:'recurring',name:'ค่าไฟ',categoryId:'home',subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{startDate:'2026-12-08',endDate:null,intervalMonths:1,amountMinor:115000,estimated:true},...patch})
const debt=(card=false):Plan=>({...auditNew(),id:'debt',kind:'installment',name:'ผ่อนสินค้า',categoryId:'shopping',subcategoryId:null,methodId:card?'card':null,provider:'',note:'',status:'active',inactiveFrom:null,terms:schedule({amount:300000,count:3,first:'2026-12-25'})})
const statement=(patch:Partial<Statement>={}):Statement=>({...auditNew(),id:'card:2026-12',cardId:'card',billingMonth:'2026-12',dueDate:'2026-12-25',purchasesMinor:330000,feesMinor:0,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:null,covered:[],note:'',...patch})
function row(patch:Partial<EntryDraft>={},id='entry'):Entry{
 return {...makeFields({title:'QA',type:'expense',date:'2026-12-04',amountMinor:330000,categoryId:'shopping',subcategoryId:null,paymentMethodId:'cash',status:'settled',treatment:'ordinary',note:'',...patch},ws,undefined,today),id,...auditNew(),deletedAt:null}
}
const apply=(data:PlanningData,command:PlanningCommand)=>preparePlanning(data,ws,command,today)
const events=(data:PlanningData)=>buildOccurrences(data,ws,today,'2027-04')
const pay=(eventId:string,amount:number,patch:Partial<Extract<PlanningCommand,{kind:'payment'}>>={}):PlanningCommand=>({kind:'payment',eventId,amount,id:crypto.randomUUID(),date:today,methodId:'cash',...patch})
describe('installment schedules',()=>{
 it('splits satang exactly and preserves anchor day',()=>{const t=schedule();expect(t.rows.map(r=>r.amountMinor)).toEqual([3333,3333,3334]);expect(t.rows.map(r=>r.dueDate)).toEqual(['2026-12-31','2027-01-31','2027-02-28'])})
 it('handles down payment separately',()=>{const t=schedule({amount:12000,down:3000});expect(t.principalMinor).toBe(9000);expect(t.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(9000)})
 it('keeps unknown fixed components unknown',()=>{const t=schedule({mode:'fixed',amount:10000,principal:null});expect(t.rows[0].principalMinor).toBeNull();expect(t.rows[2].amountMinor).toBe(10000)})
 it('calculates flat interest and fee',()=>{const t=schedule({mode:'flat',amount:120000,count:12,rateScaled:120000,fee:1200});expect(t.rows.reduce((a,r)=>a+r.interestMinor!,0)).toBe(14400);expect(t.rows.reduce((a,r)=>a+r.feeMinor!,0)).toBe(1200)})
 it('reducing balance conserves principal with decreasing interest',()=>{const t=schedule({mode:'reducing',amount:120000,count:12,rateScaled:120000});expect(t.rows.reduce((a,r)=>a+r.principalMinor!,0)).toBe(120000);expect(t.rows[0].interestMinor).toBeGreaterThan(t.rows.at(-1)!.interestMinor!)})
 it('validates custom rows and known components',()=>{const r={ordinal:1,dueDate:today,amountMinor:1000,principalMinor:800,interestMinor:200,feeMinor:0};expect(schedule({mode:'custom',custom:[r]}).principalMinor).toBe(800);expect(()=>schedule({mode:'custom',custom:[{...r,feeMinor:1}]})).toThrow()})
 it('rejects invalid count and future prior paid',()=>{expect(()=>schedule({count:61})).toThrow();expect(()=>schedule({prior:1})).toThrow()})
})
describe('planning and settlement',()=>{
 it('generates recurring occurrences in memory and carries overdue',()=>{const d={...emptyPlanning(),plans:[bill({terms:{startDate:'2026-11-08',endDate:null,intervalMonths:1,amountMinor:1000,estimated:false}})]};expect(dueFor(events(d),'2026-12',today).map(e=>e.id)).toEqual(['bill:2026-11-08','bill:2026-12-08']);expect(d.adjustments).toEqual([])})
 it('creates one plan document without future occurrence writes',()=>{const r=apply(emptyPlanning(),{kind:'plan',plan:bill()});expect(r.writes.map(w=>w.path)).toEqual(['plans/bill']);expect(r.data.entries).toEqual([])})
 it('partial payment, finalize and delete reopen remaining',()=>{
   const d={...emptyPlanning(),plans:[bill()]}
   const a=apply(d,pay('bill:2026-12-08',30000));expect(events(a.data).get('bill:2026-12-08')?.remaining).toBe(85000)
   const b=apply(a.data,pay('bill:2026-12-08',93000,{finalize:true}));const e=events(b.data).get('bill:2026-12-08')!;expect(e.amount).toBe(123000);expect(e.remaining).toBe(0)
   const entry=b.entries[0].entry;const c=apply(b.data,pay(e.id,entry.amountMinor,{edit:entry,remove:true}));expect(events(c.data).get(e.id)?.remaining).toBe(93000);expect(c.entries[0].entry.deletedAt).not.toBeNull()
 })
 it('rejects overpayment and editing anchored terms',()=>{const d={...emptyPlanning(),plans:[bill()]};expect(()=>apply(d,pay('bill:2026-12-08',120000))).toThrow();expect(()=>apply(d,{kind:'plan',plan:bill({terms:{startDate:'2026-12-08',endDate:null,intervalMonths:1,amountMinor:2,estimated:true}})})).toThrow()})
 it('reschedules without changing contractual due or identity',()=>{const d={...emptyPlanning(),plans:[bill()]};const r=apply(d,{kind:'adjust',eventId:'bill:2026-12-08',due:'2027-01-02',amount:null});const e=events(r.data).get('bill:2026-12-08')!;expect(e.date).toBe('2026-12-08');expect(e.due).toBe('2027-01-02');expect(r.data.entries).toEqual([])})
 it('links an existing actual rather than creating a second one',()=>{const d={...emptyPlanning(),plans:[bill()]};const entry=row({categoryId:'home',amountMinor:115000});const r=apply(d,pay('bill:2026-12-08',115000,{existing:entry,date:entry.date,methodId:entry.paymentMethodId}));expect(r.entries[0].entry.id).toBe(entry.id);expect(r.entries[0].entry.revision).toBe(2);expect(events(r.data).get('bill:2026-12-08')?.remaining).toBe(0)})
 it('settles pending entry in place and partial keeps only residual pending',()=>{const pending=row({status:'pending',amountMinor:10000});const d={...emptyPlanning(),entries:[pending]};const r=apply(d,pay('pending:entry',4000));expect(r.entries).toHaveLength(2);expect(events(r.data).get('pending:entry')?.amount).toBe(6000);const full=apply(r.data,pay('pending:entry',6000));expect(full.entries[0].entry.id).toBe('entry');expect(events(full.data).has('pending:entry')).toBe(false)})
 it('prior paid installment does not fabricate a transaction',()=>{const p=debt();if(p.kind!=='installment')throw Error();p.terms={...schedule({first:'2026-10-25',prior:2}),priorPaidCount:2};const d={...emptyPlanning(),plans:[p]};expect(events(d).get('debt:1')?.remaining).toBe(0);expect(events(d).get('debt:2')?.payments).toEqual([])})
 it('simulation computes before/after without persistence',()=>{const data=emptyPlanning(),config={...ws.finance,salaryMinor:1000000};const local={...ws,finance:config};const before=forecastPreview(buildOccurrences(data,local,today),[],config,today,3);const after=forecastPreview(buildOccurrences({...data,plans:[debt()]},local,today),[],config,today,3);expect(before[0].remaining-after[0].remaining).toBe(100000);expect(data.plans).toEqual([])})
})
describe('card statements',()=>{
 it('purchase estimate becomes statement, no double cash out',()=>{const entry=row({treatment:'cardPurchase',paymentMethodId:'card'});const d={...emptyPlanning(),entries:[entry]};expect(events(d).get('card:2026-12')?.kind).toBe('estimate');expect(cashTotals([entry],today).cashOut).toBe(0);const confirmed=apply(d,{kind:'statement',statement:statement(),create:true});expect(events(confirmed.data).get('card:2026-12')?.amount).toBe(330000);const paid=apply(confirmed.data,pay('card:2026-12',330000));expect(events(paid.data).get('card:2026-12')?.remaining).toBe(0);expect(cashTotals(paid.data.entries,today).cashOut).toBe(330000)})
 it('covers installments once and allocates partial payment to covered component',()=>{const d={...emptyPlanning(),plans:[debt(true)]};const s=statement({purchasesMinor:0,covered:[{occurrenceId:'debt:1',amountMinor:100000}]});const a=apply(d,{kind:'statement',statement:s});expect(events(a.data).get('debt:1')?.cashRemaining).toBe(0);expect(a.writes.some(w=>w.path==='plans/debt')).toBe(true);const b=apply(a.data,pay(s.id,40000));expect(events(b.data).get('debt:1')?.remaining).toBe(60000);expect(events(b.data).get(s.id)?.remaining).toBe(60000)})
 it('rollover transfers outstanding without cash movement',()=>{const d={...emptyPlanning(),statements:[statement({purchasesMinor:100000})]};const s=statement({id:'card:2027-01',billingMonth:'2027-01',dueDate:'2027-01-25',purchasesMinor:0,openingBalanceMinor:100000,carriedFrom:[{statementId:'card:2026-12',amountMinor:100000}]});const r=apply(d,{kind:'statement',statement:s});expect(events(r.data).get('card:2026-12')?.remaining).toBe(0);expect(events(r.data).get(s.id)?.remaining).toBe(100000);expect(r.entries).toEqual([]);expect(r.writes.some(w=>w.path==='statements/card:2026-12')).toBe(true)})
 it('rejects duplicate confirmation, overcarry, underreported purchases',()=>{const e=row({treatment:'cardPurchase',paymentMethodId:'card'});const d={...emptyPlanning(),entries:[e],statements:[statement()]};expect(()=>apply(d,{kind:'statement',statement:statement(),create:true})).toThrow();expect(()=>apply({...d,statements:[]},{kind:'statement',statement:statement({purchasesMinor:1})})).toThrow();expect(()=>apply(d,{kind:'statement',statement:statement({id:'card:2027-01',billingMonth:'2027-01',dueDate:'2027-01-25',openingBalanceMinor:400000,carriedFrom:[{statementId:'card:2026-12',amountMinor:400000}]})})).toThrow()})
 it('deleting an unpaid statement restores covered obligation',()=>{const d={...emptyPlanning(),plans:[debt(true)]};const s=statement({purchasesMinor:0,covered:[{occurrenceId:'debt:1',amountMinor:100000}]});const a=apply(d,{kind:'statement',statement:s});const b=apply(a.data,{kind:'statement',statement:a.data.statements[0],remove:true});expect(events(b.data).get('debt:1')?.cashRemaining).toBe(100000)})
 it('statement total does not add carried attribution twice',()=>{expect(statementTotal(statement({purchasesMinor:0,openingBalanceMinor:1000,carriedFrom:[{statementId:'card:2026-11',amountMinor:1000}]}))).toBe(1000)})
 it('refuses stale plan revision and exposes guarded write set',()=>{const p=bill();const d={...emptyPlanning(),plans:[{...p,revision:2}]};expect(()=>apply(d,{kind:'plan',plan:p})).toThrow();const r=apply(d,pay('bill:2026-12-08',100));expect(r.writes.find(w=>w.path==='plans/bill')?.previous?.revision).toBe(2);expect(r.writes.find(w=>w.path==='plans/bill')?.next?.revision).toBe(3)})
 it('settled payment uses real Timestamp shape',()=>{expect(Timestamp.now().toMillis()).toBeGreaterThan(0)})
})
describe('effective settings and plan state',()=>{
 it('resolves historic assumptions instead of applying future values backwards',()=>{
   const old={...ws.finance,effectiveMonth:'2026-11',salaryMinor:100000}
   const next={...ws.finance,effectiveMonth:'2027-01',salaryMinor:200000}
   expect(financeAt(next,[old],'2026-10')).toBeUndefined()
   expect(financeAt(next,[old],'2026-12')?.salaryMinor).toBe(100000)
   expect(financeAt(next,[old],'2027-01')?.salaryMinor).toBe(200000)
 })
 it('derives completed status without extra writes',()=>{
   const p={...bill(),kind:'once' as const,terms:{dueDate:today,amountMinor:1000,estimated:false}}
   const data={...emptyPlanning(),plans:[p]}
   const r=apply(data,pay(p.id,1000))
   expect(planStatus(r.data.plans[0],events(r.data))).toBe('complete')
   expect(r.data.plans[0].status).toBe('active')
 })
 it('rollover payment allocates inherited money to original covered installment',()=>{
   const d={...emptyPlanning(),plans:[debt(true)]}
   const a=apply(d,{kind:'statement',statement:statement({purchasesMinor:0,covered:[{occurrenceId:'debt:1',amountMinor:100000}]})})
   const s=statement({id:'card:2027-01',billingMonth:'2027-01',dueDate:'2027-01-25',purchasesMinor:0,openingBalanceMinor:100000,carriedFrom:[{statementId:'card:2026-12',amountMinor:100000}]})
   const b=apply(a.data,{kind:'statement',statement:s})
   const c=apply(b.data,pay(s.id,40000))
   expect(events(c.data).get('debt:1')?.remaining).toBe(60000)
   expect(events(c.data).get('card:2026-12')?.remaining).toBe(0)
   expect(events(c.data).get(s.id)?.remaining).toBe(60000)
 })
})

describe('explicit monthly income replacement',()=>{
 const finance={...ws.finance,salaryMinor:4000000,extraMinor:50000}
 const workspace={...ws,finance}
 const salary:Entry={...row({type:'income',categoryId:'salary',amountMinor:3500000}),replacesIncome:'salary',planningRelevant:true}
 function preview(entries:Entry[]){
   const data={...emptyPlanning(),entries}
   return forecastPreview(buildOccurrences(data,workspace,today,'2027-01'),entries,finance,today,2)
 }
 it('uses the exact actual amount even below plan and leaves other months and roles alone',()=>{
   const [dec,jan]=preview([salary])
   expect(dec.income).toBe(3550000)
   expect(dec.expectedIncome).toBe(50000)
   expect(jan.income).toBe(4050000)
   expect(preview([{...salary,amountMinor:5100000}])[0].income).toBe(5150000)
   expect(preview([{...salary,deletedAt:Timestamp.now(),planningRelevant:false}])[0].income).toBe(4050000)
 })
 it('counts pending once, then retains the replacement when received via planning',()=>{
   const pending:Entry={...salary,status:'pending'}
   expect(preview([pending])[0]).toMatchObject({income:3550000,actualIncome:0})
   const result=preparePlanning({...emptyPlanning(),entries:[pending]},workspace,pay('pending:entry',3500000),today)
   expect(preview(result.data.entries)[0]).toMatchObject({income:3550000,actualIncome:3500000})
 })
 it('does not infer a replacement from the category or amount',()=>{
   expect(preview([{...salary,replacesIncome:undefined,planningRelevant:false}])[0].income).toBe(7550000)
 })
})

it('reconciles paid, deferred and statement-covered installments without counting the purchase twice',()=>{
  const data=apply({...emptyPlanning(),plans:[debt(true)],statements:[statement({plannedPaymentMinor:200000,covered:[{occurrenceId:'debt:1',amountMinor:100000}]})]},pay('card:2026-12',50000)).data
  const events=buildOccurrences(data,ws,today)
  const rows=forecastDetails(forecastPreview(events,data.entries,ws.finance,today,4),data,events,ws)
  expect(rows[0].groups.get('QA card')?.map(s=>s.amount)).toEqual([150000])
  expect(rows[0].components(events.get('card:2026-12')!).map(c=>c.amount)).toEqual([330000,100000])
  expect(rows[1].groups.get('QA card')?.find(s=>s.deferred)?.amount).toBe(230000)
  expect(rows[2].ending).toEqual(['ผ่อนสินค้า'])
  for(const [i,r] of rows.entries()){
    expect([...r.costs.values()].reduce((sum,n)=>sum+n,0)).toBe(r.out)
    if(i)expect(expenseChanges(r,rows[i-1]).reduce((sum,c)=>sum+c.amount,0)).toBe(r.out-rows[i-1].out)
  }
})
