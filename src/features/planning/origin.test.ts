import { describe,it,expect } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { cashTotals } from '../transactions/domain'
import { auditNew,buildOccurrences,emptyPlanning,makeSchedule } from './domain'
import { preparePlanning } from './repository'
import { buildOriginCommand,cashAdvanceReceived,schedulePreview } from './origin'
import { applyScenario } from './scenarios'
import type { OriginDraft } from './origin'

const today='2026-12-10'
const ws=seedWorkspace('2026-12')
ws.methods.items.push(
  {id:'card',name:'บัตรทดสอบ',kind:'credit',provider:'KBank',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}},
  {id:'spay',name:'SPayLater',kind:'paylater',provider:'Shopee',color:'#f43f5e',sortOrder:3,archived:false,paylater:{dueDay:15}},
)
const draft=(patch:Partial<OriginDraft>={}):OriginDraft=>({
  kind:'installmentPurchase',title:'โทรศัพท์',date:today,amountMinor:1200000,categoryId:'shopping',subcategoryId:null,methodId:'card',receiveMethodId:'cash',
  tripId:null,note:'',downMinor:0,downPaid:true,feeSettlement:'financed',purchaseId:'buy-1',planId:'plan-1',downPaymentId:'down-1',feePaymentId:'fee-1',
  schedule:{mode:'zero',amount:1200000,principal:null,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},
  ...patch,
})

describe('installment origin',()=>{
  it('records a 12,000 THB 0% purchase without cash today or a card bill',()=>{
    const command=buildOriginCommand(draft(),ws,today)
    const result=preparePlanning(emptyPlanning(),ws,command,today)
    const events=buildOccurrences(result.data,ws,today)
    expect(result.data.entries[0].treatment).toBe('installmentPurchase')
    expect(cashTotals(result.entries.map(e=>e.entry),today).cashOut).toBe(0)
    expect(cashTotals(result.entries.map(e=>e.entry),today).installmentPurchases).toBe(1200000)
    expect([...events.values()].filter(e=>e.kind==='installment')).toHaveLength(6)
    expect([...events.values()].some(e=>e.kind==='estimate')).toBe(false)
    expect(schedulePreview(command.plan.kind==='installment'?command.plan.terms:makeSchedule(draft().schedule,today)).repayment).toBe(1200000)
  })
  it('splits 10,000 into three installments with satang remainder on the last row',()=>{
    const terms=makeSchedule({mode:'zero',amount:1000000,principal:null,down:0,count:3,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today)
    expect(terms.rows.map(r=>r.amountMinor)).toEqual([333333,333333,333334])
  })
  it('records down payment as cash today and keeps financed principal on the schedule',()=>{
    const command=buildOriginCommand(draft({amountMinor:1200000,downMinor:200000,schedule:{mode:'zero',amount:1200000,principal:null,down:200000,count:5,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'}}),ws,today)
    const result=preparePlanning(emptyPlanning(),ws,command,today)
    expect(cashTotals(result.entries.map(e=>e.entry),today).cashOut).toBe(200000)
    expect(buildOccurrences(result.data,ws,today).get('plan-1:down')?.remaining).toBe(0)
  })
  it('excludes cash advance principal from earned income and ordinary spending',()=>{
    expect(cashAdvanceReceived(2000000,50000,'withheld')).toBe(1950000)
    const command=buildOriginCommand(draft({kind:'cashAdvance',title:'ถอนเงินสด',amountMinor:2000000,categoryId:'shopping',methodId:'card',receiveMethodId:'bank',feeSettlement:'withheld',schedule:{mode:'flat',amount:2000000,principal:null,down:0,count:10,first:'2027-01-10',rateScaled:120000,ratePeriod:'year',fee:50000,prior:0,debtType:'loan'}}),ws,today)
    const result=preparePlanning(emptyPlanning(),ws,command,today)
    const totals=cashTotals(result.entries.map(e=>e.entry),today)
    expect(totals.actualEarned).toBe(0)
    expect(totals.cashIn).toBe(1950000)
    expect(totals.cashOut).toBe(0)
    expect(result.data.plans[0].kind).toBe('installment')
  })
})

describe('pay later monthly bills',()=>{
  const bill=(amount:number,month='2027-01',due='2027-01-15')=>({...auditNew(),id:'spay:'+month,methodId:'spay',billingMonth:month,dueDate:due,amountMinor:amount,note:''})
  it('creates and updates one obligation per provider month',()=>{
    const created=preparePlanning(emptyPlanning(),ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:325000,dueDate:'2027-01-15'},{billingMonth:'2027-02',amountMinor:210000,dueDate:'2027-02-15'}]},today)
    expect(created.data.paylaterBills).toHaveLength(2)
    const updated=preparePlanning(created.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:385000,dueDate:'2027-01-15'}]},today)
    expect(updated.data.paylaterBills?.find(b=>b.id==='spay:2027-01')?.amountMinor).toBe(385000)
    expect(updated.data.paylaterBills).toHaveLength(2)
    const again=preparePlanning(updated.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:385000,dueDate:'2027-01-15'}]},today)
    expect(again.writes).toEqual([])
  })
  it('keeps payment history when the bill total increases',()=>{
    const data={...emptyPlanning(),paylaterBills:[bill(385000)]}
    const paid=preparePlanning(data,ws,{kind:'payment',eventId:'spay:2027-01',id:'pay-1',amount:100000,date:today,methodId:'cash'},today)
    const updated=preparePlanning(paid.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:420000,dueDate:'2027-01-15'}]},today)
    const event=buildOccurrences(updated.data,ws,today).get('spay:2027-01')!
    expect(event.amount).toBe(420000)
    expect(event.paid).toBe(100000)
    expect(event.remaining).toBe(320000)
  })
  it('rejects a bill below the paid amount, blank omission, and accidental paid edits',()=>{
    const data={...emptyPlanning(),paylaterBills:[bill(385000)]}
    const paid=preparePlanning(data,ws,{kind:'payment',eventId:'spay:2027-01',id:'pay-1',amount:385000,date:today,methodId:'cash'},today)
    expect(()=>preparePlanning(paid.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:100000,dueDate:'2027-01-15'}]},today)).toThrow()
    expect(()=>preparePlanning(paid.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:400000,dueDate:'2027-01-15'}]},today)).toThrow()
    const unlocked=preparePlanning(paid.data,ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:400000,dueDate:'2027-01-15',unlockPaid:true}]},today)
    expect(buildOccurrences(unlocked.data,ws,today).get('spay:2027-01')?.remaining).toBe(15000)
  })
  it('supports explicit zero and multiple providers in the same month',()=>{
    ws.methods.items.push({id:'laz',name:'LazPayLater',kind:'paylater',provider:'Lazada',color:'#0ea5e9',sortOrder:4,archived:false,paylater:{dueDay:20}})
    const result=preparePlanning(emptyPlanning(),ws,{kind:'paylater',methodId:'spay',rows:[{billingMonth:'2027-01',amountMinor:0,dueDate:'2027-01-15'}]},today)
    const other=preparePlanning(result.data,ws,{kind:'paylater',methodId:'laz',rows:[{billingMonth:'2027-01',amountMinor:50000,dueDate:'2027-01-20'}]},today)
    expect(buildOccurrences(other.data,ws,today).get('spay:2027-01')?.amount).toBe(0)
    expect(buildOccurrences(other.data,ws,today).get('laz:2027-01')?.cashRemaining).toBe(50000)
  })
})

describe('scenario isolation',()=>{
  it('adds a simulated installment without mutating baseline data',()=>{
    const baseline=emptyPlanning()
    const scenario={...auditNew(),id:'sim-1',name:'ทดลองผ่อน',kind:'installment' as const,convertedId:null,payload:{mode:'zero',amount:1200000,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,debtType:'installment',categoryId:'shopping'}}
    const simulated=applyScenario(baseline,scenario)
    expect(baseline.plans).toEqual([])
    expect(simulated.plans).toHaveLength(1)
    expect(simulated.plans[0].id).toBe('scenario-sim-1')
  })
  it('keeps converted scenarios marked and leaves real plans intact',()=>{
    const baseline={...emptyPlanning(),plans:[]}
    const scenario={...auditNew(),id:'sim-2',name:'ทดลองผ่อน',kind:'installment' as const,convertedId:'buy-1',payload:{mode:'zero',amount:1200000,down:0,count:6,first:'2027-01-10'}}
    expect(scenario.convertedId).toBe('buy-1')
    expect(applyScenario(baseline,scenario).plans[0].id).toBe('scenario-sim-2')
    expect(baseline.plans).toEqual([])
  })
})

describe('credit installment modes',()=>{
  it('keeps a bank-provided fixed installment confirmed',()=>{
    const terms=makeSchedule({mode:'fixed',amount:210000,principal:1200000,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today)
    expect(terms.confidence).toBe('confirmed')
    expect(terms.rows.every(r=>r.amountMinor===210000)).toBe(true)
  })
  it('calculates annual reducing-balance interest',()=>{
    const terms=makeSchedule({mode:'reducing',amount:1200000,principal:null,down:0,count:12,first:'2027-01-10',rateScaled:120000,ratePeriod:'year',fee:0,prior:0,debtType:'loan'},today)
    expect(terms.rows.reduce((a,r)=>a+(r.principalMinor??0),0)).toBe(1200000)
    expect(terms.rows[0].interestMinor).toBeGreaterThan(terms.rows.at(-1)!.interestMinor!)
  })
  it('records a paid-now cash advance fee as cash out and keeps principal out of income',()=>{
    const command=buildOriginCommand(draft({kind:'cashAdvance',title:'ถอนเงินสด',amountMinor:2000000,methodId:'card',receiveMethodId:'bank',feeSettlement:'paidNow',schedule:{mode:'zero',amount:2000000,principal:null,down:0,count:4,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:50000,prior:0,debtType:'loan'}}),ws,today)
    const result=preparePlanning(emptyPlanning(),ws,command,today)
    const totals=cashTotals(result.entries.map(e=>e.entry),today)
    expect(totals.actualEarned).toBe(0)
    expect(totals.cashIn).toBe(2000000)
    expect(totals.cashOut).toBe(50000)
  })
})
