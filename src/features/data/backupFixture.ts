import { seedWorkspace } from '../settings/schema'
import { auditNew,buildOccurrences,forecastPreview,makeSchedule } from '../planning/domain'
import { cashTotals,makeFields,type Entry } from '../transactions/domain'
import type { Backup } from './domain'
import { dashboardMetrics } from '../overview/metrics'
import { reportModel } from '../overview/report'
import { tripSummary } from '../overview/tripInsights'
import { calendarMonth } from '../transactions/calendar'

const ws=seedWorkspace('2026-12')
export function entry(i:number):Entry{return {...auditNew(),...makeFields({type:'expense',title:'QA_TEST '+i,date:'2026-12-01',amountMinor:100+i,categoryId:'food',subcategoryId:null,paymentMethodId:null,status:'settled',treatment:'ordinary',note:''},ws,undefined,'2026-12-10'),id:'qa-'+String(i).padStart(4,'0'),deletedAt:null}}

// The in-memory SDK and the Firestore Emulator receive the same independent source documents.
export const asOf='2026-12-10'
export function seedDocuments(put:(key:string,value:object)=>void){
 const audit=auditNew(),date='2026-12-01'
 const times={createdAt:audit.createdAt,updatedAt:audit.updatedAt}
 put('',{...ws.profile,...times,displayName:'QA'})
 put('configs/preferences',{...ws.preferences,...times,forecastMonths:6})
 put('configs/finance',{...ws.finance,...times,openingCashMinor:50000,salaryMinor:900000,livingMinor:30000,categoryBudgets:{food:10000},additions:[{id:'gift',name:'Gift',date,amountMinor:111,categoryId:'extra'}]})
 put('monthlyConfigs/2026-11',{...ws.finance,...times,effectiveMonth:'2026-11',month:'2026-11',salaryMinor:800000})
 put('masters/trips',{...ws.trips,...times,items:[{id:'trip',name:'Trip',startDate:date,archived:true}]})
 put('masters/categories',{...ws.categories,...times,items:ws.categories.items.map(c=>c.id==='food'?{...c,children:[{id:'tea',name:'Tea',archived:false,sortOrder:0}]}:c)})
 const method={provider:'QA',color:'#123456',archived:false,sortOrder:3}
 put('masters/paymentMethods',{...ws.methods,...times,items:[...ws.methods.items,
  {...method,id:'cc',name:'Card',kind:'credit',card:{limitMinor:1000000,cutDay:3,payDay:15}},
  {...method,id:'pl',name:'Later',kind:'paylater',paylater:{dueDay:12}}]})
 const plan={...audit,name:'QA',categoryId:'shopping',subcategoryId:null,provider:'QA',methodId:null,note:'',status:'active',inactiveFrom:null}
 put('plans/rent',{...plan,kind:'recurring',terms:{startDate:date,endDate:null,intervalMonths:1,amountMinor:1000,estimated:false}})
 put('plans/once',{...plan,kind:'once',terms:{dueDate:date,amountMinor:500,estimated:true}})
 put('adjustments/once',{...audit,occurrenceId:'once',ownerId:'once',originalDueDate:date,originalAmountMinor:500,amountMinor:600,rescheduledDate:'2026-12-13',cancelled:false,finalized:true})
 for(const id of ['phone','loan']){
  const terms=makeSchedule({mode:'zero',amount:12000,principal:null,down:0,count:3,first:date,rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:id==='phone'?'installment':'cashAdvance'},asOf)
  put('plans/'+id,{...plan,methodId:'cc',kind:'installment',terms:{...terms,originTransactionId:id+'-origin'}})
 }
 const bill={...audit,cardId:'cc',billingMonth:'2026-12',dueDate:'2026-12-15',purchasesMinor:2000,feesMinor:100,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:null,covered:[{occurrenceId:'phone:1',amountMinor:4000}],note:''}
 put('statements/cc:2026-12',bill)
 put('statements/cc:2027-01',{...bill,billingMonth:'2027-01',dueDate:'2027-01-15',purchasesMinor:0,feesMinor:0,covered:[],openingBalanceMinor:1100,carriedFrom:[{statementId:'cc:2026-12',amountMinor:1100}]})
 put('paylaterBills/pl:2026-12',{...audit,methodId:'pl',billingMonth:'2026-12',dueDate:'2026-12-12',amountMinor:700,note:''})
 put('scenarios/bonus',{...audit,kind:'income',name:'Bonus',payload:{date,categoryId:'extra',amountMinor:300},convertedId:null})
 for(const kind of ['installment','cashAdvance']){
  put('scenarios/'+kind,{...audit,kind,name:kind,payload:{amount:12000,first:date,mode:'zero',count:3,methodId:'cc',categoryId:'shopping'},convertedId:kind==='installment'?'phone':null})
 }
 for(const kind of ['recurring','once']){
  put('scenarios/'+kind,{...audit,kind,name:kind,payload:{date,amountMinor:500,categoryId:'shopping'},convertedId:null})
 }
 put('scenarios/later',{...audit,kind:'paylater',name:'QA',payload:{methodId:'pl',amountMinor:700,billingMonth:'2026-12',dueDate:'2026-12-12'},convertedId:null})
 put('scenarios/settle',{...audit,kind:'settlement',name:'QA',payload:{date,planId:'loan',payoffMinor:11000,feeMinor:100},convertedId:null})
 const {id:unused,...base}=entry(1);void unused
 const add=(id:string,amountMinor:number,fields:Partial<Entry>)=>{
  put('transactions/'+id,{...base,title:id,amountMinor,planningRelevant:true,...fields})
  if(fields.slipHash)put('slipReferences/'+fields.slipHash,{transactionId:id})
 }
 add('income',900000,{type:'income',categoryId:'salary',replacesIncome:'salary'})
 add('loan-origin',12000,{type:'income',categoryId:'extra',treatment:'loanProceeds',originPlanId:'loan'})
 add('phone-origin',12000,{treatment:'installmentPurchase',originPlanId:'phone',paymentMethodId:'cc',tripId:'trip'})
 add('card',2000,{treatment:'cardPurchase',paymentMethodId:'cc',cardId:'cc',billingMonth:'2026-12',cardDue:bill.dueDate})
 add('payment',5000,{categoryId:'credit',statementId:'cc:2026-12',occurrenceId:'cc:2026-12',slipHash:'a'.repeat(64),slipTime:'12:34'})
 add('later',700,{occurrenceId:'pl:2026-12'})
 add('rent',1000,{occurrenceId:'rent:'+date,planId:'rent'})
 add('tea',125,{tripId:'trip',subcategoryId:'tea',planningRelevant:false,importKey:'trip-v1:tea',paymentMethodId:'cash'})
 add('pending',321,{status:'pending'})
 add('pending-income',654,{status:'pending',type:'income',categoryId:'extra'})
 add('removed',999999,{deletedAt:audit.updatedAt,slipHash:'b'.repeat(64),planningRelevant:false})
}
export function balances({transactions,planning,workspace}:Backup){
 const events=buildOccurrences(planning,workspace,asOf)
 const finance=workspace.finance
 return {
  cash:cashTotals(transactions,asOf),
  dashboard:dashboardMetrics({today:asOf,finance,entries:transactions,openingEntries:transactions,events,planning,openingLoaded:true}),
  forecast:forecastPreview(events,transactions,finance,asOf,12,planning.financeHistory),
  report:reportModel(transactions,planning,events,'2026-12-01','2026-12-31',asOf),
  calendar:calendarMonth(transactions,'2026-12',asOf),
  trip:tripSummary(transactions,'trip',asOf),
  events,
 }
}
