import type { QueryClient } from '@tanstack/react-query'
import type { Workspace } from '../src/features/settings/schema'
import type { Entry } from '../src/features/transactions/domain'
import { auditNew,emptyPlanning,makeSchedule,type Plan,type ScheduleRow,type Statement } from '../src/features/planning/domain'
import { shiftMonth } from '../src/lib/dates'

// Synthetic entries with the restore's relevant shapes and reconciliation totals.
export function seedRestored2026(client:QueryClient,workspace:Workspace,today:string){
  const audit=auditNew()
  workspace.finance={...workspace.finance,effectiveMonth:'2026-12',additions:[
    {id:'future-income',name:'รายได้ตามแผนเดือนหน้า',date:'2027-01-25',amountMinor:4100000,categoryId:'extra'},
  ]}
  function entry(id:string,date:string,amountMinor:number,fields:Partial<Entry>={}):Entry{
    return {...audit,id,date,month:date.slice(0,7),amountMinor,title:id,type:'expense',categoryId:'food',subcategoryId:null,
      paymentMethodId:null,status:'settled',treatment:'ordinary',cardId:null,billingMonth:null,cardDue:null,
      occurrenceId:null,planId:null,statementId:null,planningRelevant:false,note:'',importKey:null,deletedAt:null,...fields}
  }
  const salaries=Array.from({length:12},(_,i)=>entry('test-salary-'+i,shiftMonth('2026-01',i)+(i===0?'-01':'-25'),
    i===11?3848257:3100000+i*10000,{title:'เงินเดือนทดสอบ',type:'income',categoryId:'salary',
      ...(i<7?{replacesIncome:'salary',planningRelevant:true}:{})}))
  const rows:ScheduleRow[]=Array.from({length:11},(_,i)=>({ordinal:i+1,dueDate:shiftMonth('2026-01',i)+'-15',
    amountMinor:i===10?555188:550000,principalMinor:null,interestMinor:null,feeMinor:null}))
  const debt:Plan={...audit,id:'historical-card-debt',kind:'installment',name:'ชำระบัตร KBank ย้อนหลัง (จำลอง)',categoryId:'credit',
    subcategoryId:null,methodId:null,provider:'KBank',note:'',status:'active',inactiveFrom:null,
    terms:makeSchedule({mode:'custom',debtType:'card',custom:rows,first:rows[0].dueDate,count:rows.length,amount:0,principal:null,
      down:0,rateScaled:0,ratePeriod:'year',fee:0,prior:0},today)}
  const payments=rows.map(row=>entry('test-payment-'+row.ordinal,row.dueDate,row.amountMinor,{
    title:'ชำระบัตร KBank ย้อนหลัง (จำลอง)',categoryId:'credit',occurrenceId:debt.id+':'+row.ordinal,planId:debt.id,planningRelevant:true,
  }))
  const statement:Statement={...audit,id:'card:2026-12',cardId:'card',billingMonth:'2026-12',dueDate:'2026-12-31',purchasesMinor:100000,
    feesMinor:0,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:null,covered:[],note:''}
  const entries=[...salaries,...payments,
    entry('test-purchase','2026-12-05',100000,{treatment:'cardPurchase',paymentMethodId:'card',cardId:'card',billingMonth:statement.billingMonth,cardDue:statement.dueDate,planningRelevant:true}),
    entry('test-statement-payment',statement.dueDate,100000,{categoryId:'credit',occurrenceId:statement.id,statementId:statement.id,planningRelevant:true}),
    entry('test-loan','2026-01-31',250000,{type:'income',treatment:'loanProceeds',categoryId:'extra'}),
    entry('before-year','2025-12-31',100000),
    entry('after-year','2027-01-01',100000,{status:'pending',planningRelevant:true}),
  ]
  client.setQueryData(['uid','test','planningInputs'],{...emptyPlanning(),plans:[debt],statements:[statement],financeHistory:[],entries:entries.filter(entry=>entry.planningRelevant)})
  for(const month of new Set(entries.map(entry=>entry.month))){
    client.setQueryData(['uid','test','transactions',month],entries.filter(entry=>entry.month===month))
  }
}
