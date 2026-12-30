import { describe,it,expect } from 'vitest'
import { QueryClient,QueryObserver } from '@tanstack/react-query'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import { auditNew,buildOccurrences,emptyPlanning,forecastPreview,mergeEntries,makeSchedule } from '../planning/domain'
import type { PlanningData,Plan,Statement,ScheduleInput } from '../planning/domain'
import { cashTotals,monthsInRange } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
import { reportModel } from './report'
import { dashboardMetrics } from './metrics'
import { tripSummary } from './tripInsights'
import { refetchInvalidated } from '../transactions/useMonthlyEntries'

const today='2026-06-26'
const ws=seedWorkspace('2026-06')
const empty=emptyPlanning()
let serial=0
function entry(amountMinor:number,patch:Partial<Entry>={}):Entry{
 const id='entry-'+(++serial)
 return {...auditNew(),id,date:'2026-06-25',month:'2026-06',title:id,type:'expense',amountMinor,categoryId:'food',subcategoryId:null,paymentMethodId:null,status:'settled',treatment:'ordinary',cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,planningRelevant:false,note:'',importKey:null,deletedAt:null,...patch}
}
describe('trip insights (direct expenses only)',()=>{
 it('separates consumption, cash, card, pending, deleted, linked and distinct trips',()=>{
  const rows=[entry(100,{tripId:'a'}),entry(200,{tripId:'a',treatment:'cardPurchase'}),entry(300,{tripId:'a',status:'pending'}),entry(400,{tripId:'a',occurrenceId:'linked'}),entry(500,{tripId:'b'}),entry(600,{tripId:'a',deletedAt:Timestamp.now()}),entry(700),entry(800,{tripId:'a',date:'2026-06-27'})]
  const s=tripSummary(rows,'a',today)
  expect(s.consumption).toBe(300);expect(s.cashOut).toBe(100);expect(s.cardPurchases).toBe(200);expect(s.pendingExpense).toBe(300);expect(s.excluded).toBe(1)
  expect(s.categories.get('food')).toBe(300)
  expect(tripSummary(rows,'b',today).consumption).toBe(500)
  expect(tripSummary(rows,'',today).consumption).toBe(800)
 })
})
const common={...auditNew(),name:'QA',categoryId:'home',subcategoryId:null,methodId:null,provider:'',note:'',status:'active' as const,inactiveFrom:null}
const recurring=(id:string,amountMinor:number,startDate:string,intervalMonths=1):Plan=>({...common,id,kind:'recurring',terms:{startDate,endDate:null,intervalMonths,amountMinor,estimated:false}})
const debt=(id:string,patch:Partial<ScheduleInput>,methodId:string|null=null):Plan=>({...common,id,kind:'installment',methodId,terms:makeSchedule({mode:'zero',amount:120000,principal:null,down:0,count:3,first:'2026-06-25',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment',...patch},today)})
function statement(id='card',billingMonth='2026-06',patch:Partial<Statement>={}):Statement{return {...auditNew(),id:id+':'+billingMonth,cardId:id,billingMonth,dueDate:billingMonth+'-25',purchasesMinor:0,feesMinor:0,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:null,covered:[],note:'',...patch}}
const card=(id='card')=>({id,name:id,kind:'credit' as const,provider:'',color:'#6366f1',sortOrder:5,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}})
const paid=(amount:number,id:string,patch:Partial<Entry>={})=>entry(amount,{occurrenceId:id,planningRelevant:true,...patch})
const purchase=(amount:number,id='card',patch:Partial<Entry>={})=>entry(amount,{treatment:'cardPurchase',cardId:id,billingMonth:'2026-06',cardDue:'2026-06-25',paymentMethodId:id,planningRelevant:true,...patch})
function report(d:PlanningData,rows:Entry[],start='2026-06-01',end='2026-06-30',now=today){return reportModel(rows,d,buildOccurrences(d,ws,now),start,end,now)}
describe('shared forecast and report parity',()=>{
 it('matches the frozen prototype v0.6 June fixture',()=>{
  const local=seedWorkspace('2026-06')
  local.methods.items.push(card('cloud'),card('orchid'))
  local.finance={...local.finance,salaryMinor:3820000,salaryDay:2,extraMinor:280000,extraDay:27,livingMinor:1030000,targetMinor:900000}
  const plans=[recurring('net',69000,'2026-06-23'),recurring('film',41900,'2026-06-30'),recurring('cloud-backup',9900,'2026-06-30'),recurring('music',14900,'2026-06-28'),recurring('mobile',39900,'2026-06-27'),recurring('power',115000,'2026-06-08'),recurring('water',22000,'2026-06-29'),recurring('rent',780000,'2026-06-05'),recurring('insurance',2450000,'2026-09-30',12),recurring('backup-annual',190000,'2026-08-31',12),debt('laptop',{amount:2400000,count:8,first:'2026-03-25',prior:3},'cloud'),debt('personal',{mode:'fixed',amount:920000,principal:6400000,count:8,first:'2026-05-15',prior:1}),debt('small',{amount:360000,count:3,first:'2026-06-18'}),debt('tiktok',{mode:'fixed',amount:66000,principal:240000,count:4,first:'2026-05-09',prior:1}),debt('finished',{amount:540000,count:3,first:'2026-02-10',prior:3})]
  const rows=[...([18550,50000,14500,225000,126075,95000,84325,42000,110000,75000,64000,42000,55000].map(v=>entry(v))),entry(420000,{type:'income',categoryId:'extra'}),entry(155000,{type:'income',categoryId:'extra'}),paid(3820000,'salary:2026-06',{type:'income',categoryId:'salary',date:'2026-06-02'}),paid(780000,'rent:2026-06-05',{categoryId:'home',planId:'rent'}),paid(250000,'cloud:2026-06',{categoryId:'credit',statementId:'cloud:2026-06'}),paid(50000,'small:1',{categoryId:'shopping',planId:'small'}),purchase(145000,'cloud'),purchase(124000,'orchid'),entry(280000,{type:'income',categoryId:'extra',status:'pending',planningRelevant:true,date:'2026-06-17'}),paid(69000,'net:2026-06-23',{status:'pending'}),paid(102045,'power:2026-06-08',{status:'pending'})]
  const d={...empty,plans,entries:rows.filter(e=>e.planningRelevant),statements:[statement('cloud','2026-06',{purchasesMinor:145000,feesMinor:9000,openingBalanceMinor:100000,plannedPaymentMinor:354000,covered:[{occurrenceId:'laptop:4',amountMinor:300000}]}),statement('orchid','2026-06',{purchasesMinor:124000,dueDate:'2026-06-28',plannedPaymentMinor:124000})]}
  const actual=cashTotals(rows,today)
  expect(actual.actualEarned).toBe(4395000);expect(actual.cashOut).toBe(2081450)
  const [f]=forecastPreview(buildOccurrences(d,local,today),mergeEntries(d.entries,rows),local.finance,today,1)
  expect(f.income).toBe(4955000);expect(f.out).toBe(3706600);expect(f.remaining).toBe(1248400)
 })
 it('preserves budget when an ordinary pending amount settles',()=>{
  const config={...ws.finance,livingMinor:100000,categoryBudgets:{food:50000}}
  const local={...ws,finance:config},pending=entry(20000,{status:'pending',planningRelevant:true})
  const before=forecastPreview(buildOccurrences({...empty,entries:[pending]},local,today),[pending],config,today,1)[0]
  const actual={...pending,status:'settled' as const,planningRelevant:false}
  const after=forecastPreview(buildOccurrences(empty,local,today),[actual],config,today,1)[0]
  expect(before.out).toBe(after.out);expect(before.living).toBe(80000)
 })
 it('separates financing from earned income and projected surplus',()=>{const [f]=forecastPreview(new Map(),[entry(100000,{type:'income',treatment:'loanProceeds'})],ws.finance,today,1);expect(f.income).toBe(0);expect(f.financing).toBe(100000)})
 it('does not carry past expected income but carries overdue explicit pending',()=>{const local={...ws,finance:{...ws.finance,effectiveMonth:'2026-05',salaryMinor:10000}};const p=entry(5000,{date:'2026-05-20',month:'2026-05',status:'pending',type:'income',categoryId:'extra',planningRelevant:true});const d={...empty,entries:[p]};expect(forecastPreview(buildOccurrences(d,local,today),[p],local.finance,today,1)[0].income).toBe(15000)})
 it('uses category remainders without masking overbudget spending',()=>{const f={...ws.finance,livingMinor:10000,categoryBudgets:{food:3000}};const [v]=forecastPreview(new Map(),[entry(5000)],f,today,1);expect(v.living).toBe(7000);expect(v.out).toBe(12000)})
 it('splits planned card payment, never fabricating rollover or cash',()=>{const s=statement('card','2026-06',{purchasesMinor:50000,plannedPaymentMinor:20000});const d={...empty,statements:[s]};const f=forecastPreview(buildOccurrences(d,ws,today),[],ws.finance,today,2);expect(f.map(v=>v.scheduledOut)).toEqual([20000,30000]);expect(f[0].actualOut).toBe(0)})
 it('deduplicates overlaps by revision',()=>{const e=entry(100);expect(mergeEntries([e],[{...e,amountMinor:200,revision:2}])[0].amountMinor).toBe(200);expect(mergeEntries([e],[{...e,revision:2,deletedAt:Timestamp.now()}])).toEqual([])})
 it('filters exact report boundaries and pending separately',()=>{const rows=[entry(100,{date:'2026-06-01'}),entry(200,{date:'2026-06-15'}),entry(300,{date:'2026-06-16',status:'pending'})];const m=report(empty,rows,'2026-06-10','2026-06-16');expect(m.cashOut).toBe(200);expect(m.pendingExpense).toBe(300);expect(monthsInRange('2026-05-31','2026-06-01')).toEqual(['2026-05','2026-06'])})
})
describe('consumption attribution',()=>{
 it('purchase + payment counts known purchases once',()=>{const p=purchase(330000),s=statement('card','2026-06',{purchasesMinor:330000}),e=paid(330000,s.id);const m=report({...empty,statements:[s],entries:[p,e]},[p,e]);expect(m.cashOut).toBe(330000);expect(m.consumption).toBe(330000)})
 it('attributes only unrecorded purchase portion actually paid',()=>{const p=purchase(10000),s=statement('card','2026-06',{purchasesMinor:30000,feesMinor:1000}),e=paid(16000,s.id);const m=report({...empty,statements:[s],entries:[p,e]},[p,e]);expect(m.consumption).toBe(16000);expect(m.unrecordedPurchases).toBe(5000);expect(m.parts.combined).toBe(1000)})
 it('replays earlier cash across report boundaries for principal rounding',()=>{const p=debt('debt',{mode:'custom',principal:3,custom:[{ordinal:1,dueDate:'2026-06-25',amountMinor:7,principalMinor:3,interestMinor:3,feeMinor:1}]});const a=paid(2,'debt:1',{date:'2026-05-25',month:'2026-05'}),b=paid(5,'debt:1');const d={...empty,plans:[p],entries:[a,b]};const m=report(d,[b]);expect(m.parts.principal).toBe(3);expect(m.parts.interest+m.parts.fees).toBe(2);expect(m.consumption).toBe(2)})
 it('unknown installment components stay unknown',()=>{const p=debt('d',{mode:'fixed',amount:10000});const e=paid(10000,'d:1');const m=report({...empty,plans:[p],entries:[e]},[e]);expect(m.parts.unknown).toBe(10000);expect(m.consumption).toBe(0)})
 it('rollover carries liability only, then attributes subsequent cash once',()=>{const a=statement('card','2026-06',{purchasesMinor:30000}),b=statement('card','2026-07',{openingBalanceMinor:30000,carriedFrom:[{statementId:a.id,amountMinor:30000}]}),d={...empty,statements:[a,b]};expect(report(d,[]).cashOut).toBe(0);const e=paid(30000,b.id,{date:'2026-07-25',month:'2026-07'});const m=report({...d,entries:[e]},[e],'2026-07-01','2026-07-31','2026-07-26');expect(m.cashOut).toBe(30000);expect(m.consumption).toBe(30000)})
 it('rollover of covered installment keeps principal out of consumption',()=>{const local={...ws,methods:{...ws.methods,items:[...ws.methods.items,card()]}};const p=debt('d',{amount:60000,count:3},'card'),a=statement('card','2026-06',{covered:[{occurrenceId:'d:1',amountMinor:20000}]}),b=statement('card','2026-07',{openingBalanceMinor:20000,carriedFrom:[{statementId:a.id,amountMinor:20000}]}),e=paid(20000,b.id,{date:'2026-07-25',month:'2026-07'}),d={...empty,plans:[p],statements:[a,b],entries:[e]};const m=reportModel([e],d,buildOccurrences(d,local,'2026-07-26'),'2026-07-01','2026-07-31','2026-07-26');expect(m.parts.principal).toBe(20000);expect(m.consumption).toBe(0);expect(m.cashOut).toBe(20000)})
 it('counts installment purchase once and not as cash today',()=>{
  const buy=entry(1200000,{treatment:'installmentPurchase',originPlanId:'phone',planningRelevant:true,categoryId:'shopping'})
  const plan=debt('phone',{amount:1200000,count:6,first:'2026-07-10'})
  const d={...empty,plans:[plan],entries:[buy]}
  const m=report(d,[buy])
  expect(m.installmentPurchases).toBe(1200000)
  expect(m.cashOut).toBe(0)
  expect(m.consumption).toBe(1200000)
 })
 it('treats Pay Later bills as obligations without fabricating category spending',()=>{
  const local={...ws,methods:{...ws.methods,items:[...ws.methods.items,{id:'spay',name:'SPayLater',kind:'paylater' as const,provider:'Shopee',color:'#f43f5e',sortOrder:6,archived:false,paylater:{dueDay:15}}]}}
  const bill={...auditNew(),id:'spay:2026-06',methodId:'spay',billingMonth:'2026-06',dueDate:'2026-06-15',amountMinor:385000,note:''}
  const d={...empty,paylaterBills:[bill]}
  const events=buildOccurrences(d,local,today)
  expect(events.get(bill.id)?.cashRemaining).toBe(385000)
  const paidEntry=paid(100000,bill.id)
  const m=reportModel([paidEntry],{...d,entries:[paidEntry]},buildOccurrences({...d,entries:[paidEntry]},local,today),'2026-06-01','2026-06-30',today)
  expect(m.cashOut).toBe(100000)
  expect(m.debtCash).toBe(100000)
  expect(m.parts.unknown).toBe(100000)
  expect(m.consumption).toBe(0)
  expect(m.obligations.paylater).toBe(285000)
 })
})
describe('dashboard metrics',()=>{
 it('does not treat forecast income as received cash',()=>{
  const metrics=dashboardMetrics({today,finance:ws.finance,entries:[],openingEntries:[],events:buildOccurrences(empty,ws,today),planning:empty,openingLoaded:false})
  expect(metrics.cashBase).toBeNull()
  expect(metrics.spendableLabel).toContain('ประมาณ')
  expect(metrics.forecastIncome).toBeGreaterThanOrEqual(0)
 })
})
describe('shared query cache',()=>{
 it('reuses complete cached scopes on mount but reloads invalidated ones',async()=>{
  const qc=new QueryClient({defaultOptions:{queries:{staleTime:0,refetchOnMount:refetchInvalidated,retry:false,gcTime:0}}})
  let calls=0;const key=['uid','test','transactions','2026-06'];const queryFn=async()=>++calls
  await qc.fetchQuery({queryKey:key,queryFn})
  const observer=new QueryObserver(qc,{queryKey:key,queryFn})
  const unsub=observer.subscribe(()=>{})
  expect(calls).toBe(1);unsub()
  await qc.invalidateQueries({queryKey:key,refetchType:'none'})
  const again=new QueryObserver(qc,{queryKey:key,queryFn})
  const stop=again.subscribe(()=>{})
  await again.refetch({cancelRefetch:false});expect(calls).toBe(2);stop();qc.clear()
 })
})
describe('rollover and metrics follow-up',()=>{
 it('does not defer the remaining planned current payment a second time after actual rollover',()=>{
  const s=statement('card','2026-06',{purchasesMinor:50000,plannedPaymentMinor:20000})
  const next=statement('card','2026-07',{openingBalanceMinor:30000,carriedFrom:[{statementId:s.id,amountMinor:30000}]})
  const d={...empty,statements:[s,next]}
  const f=forecastPreview(buildOccurrences(d,ws,today),[],ws.finance,today,2)
  expect(f.map(v=>v.scheduledOut)).toEqual([20000,30000])
  expect(f.map(v=>v.actualOut)).toEqual([0,0])
 })
})
it('shows outstanding covered installment only through the statement',()=>{
 const local={...ws,methods:{...ws.methods,items:[...ws.methods.items,card()]}}
 const p=debt('d',{amount:60000,count:3},'card')
 const s=statement('card','2026-06',{covered:[{occurrenceId:'d:1',amountMinor:20000}]})
 const d={...empty,plans:[p],statements:[s]}
 const m=reportModel([],d,buildOccurrences(d,local,today),'2026-06-01','2026-06-30',today)
 expect(m.obligations).toEqual({installments:40000,statements:20000,estimates:0,paylater:0})
})
