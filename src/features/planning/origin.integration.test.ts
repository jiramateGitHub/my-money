import { describe,it,expect } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { cashTotals } from '../transactions/domain'
import { buildOccurrences,emptyPlanning,forecastPreview } from './domain'
import { preparePlanning } from './repository'
import { buildOriginCommand,schedulePreview } from './origin'
import { emptyOriginForm,normalizeOriginForm,originTerms } from './originForm'
import { planDebtSummary } from './allocation'
import { reportModel } from '../overview/report'
import type { OriginDraft } from './origin'
import type { OriginFormState } from './originForm'

const today='2026-12-10'
const ws=seedWorkspace('2026-12')
ws.methods.items.push(
  {id:'card',name:'บัตรทดสอบ',kind:'credit',provider:'KBank',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}},
)

function form(kind:'installmentPurchase'|'cashAdvance',patch:Partial<OriginFormState>):OriginFormState{
  return {...emptyOriginForm(kind,'card'),title:kind==='cashAdvance'?'ถอนเงินสด':'โทรศัพท์',categoryId:'shopping',methodId:'card',receiveMethodId:'bank',date:today,first:'2027-01-10',...patch}
}

function save(kind:'installmentPurchase'|'cashAdvance',patch:Partial<OriginFormState>){
  const state=form(kind,patch)
  const normalized=normalizeOriginForm(state,kind)
  const preview=originTerms(state,kind,today)
  const draft:OriginDraft={kind,title:state.title,date:state.date,amountMinor:normalized.purchaseMinor,categoryId:state.categoryId,subcategoryId:null,methodId:state.methodId,receiveMethodId:state.receiveMethodId,tripId:null,note:'',downMinor:normalized.downMinor,downPaid:state.downPaid,schedule:normalized.schedule,feeSettlement:normalized.feeSettlement,explicitFeeMinor:normalized.explicitFeeMinor,feeIncludedInConfirmed:normalized.feeIncludedInConfirmed,terms:preview,purchaseId:'buy-1',planId:'plan-1',downPaymentId:'down-1',feePaymentId:'fee-1'}
  const command=buildOriginCommand(draft,ws,today)
  const result=preparePlanning(emptyPlanning(),ws,command,today)
  const saved=result.data.plans[0]
  if(saved.kind!=='installment')throw Error('expected installment')
  return {state,preview,command,result,saved,events:buildOccurrences(result.data,ws,today),totals:cashTotals(result.entries.map(e=>e.entry),today)}
}

describe('origin form to saved schedule',()=>{
  it('preserves linked contract terms on rename and rejects fee changes even before first payment',()=>{
    const {saved,result}=save('cashAdvance',{amount:'12000',fee:'500',feeSettlement:'withheld'})
    const renamed=preparePlanning(result.data,ws,{kind:'plan',plan:{...saved,name:'New name'}},today)
    expect(renamed.data.plans[0].terms).toEqual(saved.terms)
    expect(()=>preparePlanning(result.data,ws,{kind:'plan',plan:{...saved,terms:{...saved.terms,feeSettlement:'financed'}}},today)).toThrow()
  })
  it('keeps a fixed 2,100 x 6 product installment at 12,600',()=>{
    const {preview,saved,command}=save('installmentPurchase',{amount:'12000',installmentAmount:'2100',count:6,mode:'fixed'})
    expect(preview.rows.map(r=>r.amountMinor)).toEqual([210000,210000,210000,210000,210000,210000])
    expect(saved.terms.rows.map(r=>r.amountMinor)).toEqual(preview.rows.map(r=>r.amountMinor))
    expect(saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(1260000)
    expect(saved.terms.principalMinor).toBe(1200000)
    expect(schedulePreview(command.plan.kind==='installment'?command.plan.terms:preview).repayment).toBe(1260000)
  })
  it('keeps a fixed cash advance 2,200 x 10 at 22,000',()=>{
    const {preview,saved}=save('cashAdvance',{amount:'20000',installmentAmount:'2200',count:10,mode:'fixed'})
    expect(preview.rows[0].amountMinor).toBe(220000)
    expect(saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(2200000)
    expect(saved.terms.principalMinor).toBe(2000000)
  })
  it('finances 12,000 after a 3,000 down payment on a 15,000 purchase',()=>{
    const {saved,totals}=save('installmentPurchase',{amount:'15000',down:'3000',installmentAmount:'2100',count:6,mode:'fixed'})
    expect(saved.terms.principalMinor).toBe(1200000)
    expect(saved.terms.downMinor).toBe(300000)
    expect(saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(1260000)
    expect(totals.cashOut).toBe(300000)
    expect(saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)+saved.terms.downMinor).toBe(1560000)
  })
  it('rejects a fixed schedule whose repayment is below principal',()=>{
    expect(()=>save('installmentPurchase',{amount:'12000',installmentAmount:'1000',count:6,mode:'fixed'})).toThrow()
  })
  it('records withheld, paid-now and financed cash-advance fees',()=>{
    const withheld=save('cashAdvance',{amount:'12000',count:6,mode:'zero',fee:'500',feeSettlement:'withheld'})
    expect(withheld.command.purchase.amountMinor).toBe(1150000)
    expect(withheld.totals.cashIn).toBe(1150000)
    expect(withheld.totals.cashOut).toBe(0)
    expect(withheld.saved.terms.principalMinor).toBe(1200000)
    expect(withheld.saved.terms.explicitFeeMinor).toBe(50000)
    const paid=save('cashAdvance',{amount:'12000',count:6,mode:'zero',fee:'500',feeSettlement:'paidNow'})
    expect(paid.command.purchase.amountMinor).toBe(1200000)
    expect(paid.totals.cashIn).toBe(1200000)
    expect(paid.totals.cashOut).toBe(50000)
    const financed=save('cashAdvance',{amount:'12000',count:6,mode:'zero',fee:'500',feeSettlement:'financed'})
    expect(financed.command.purchase.amountMinor).toBe(1200000)
    expect(financed.saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(1250000)
    expect(financed.totals.cashOut).toBe(0)
  })
  it('records a product installment paid-now fee as cash today',()=>{
    const {saved,totals}=save('installmentPurchase',{amount:'12000',count:6,mode:'zero',fee:'500',feeSettlement:'paidNow'})
    expect(saved.terms.rows.reduce((a,r)=>a+r.amountMinor,0)).toBe(1200000)
    expect(totals.cashOut).toBe(50000)
    expect(totals.installmentPurchases).toBe(1200000)
  })
  it('keeps zero, flat, reducing and custom preview equal to saved terms',()=>{
    for(const patch of [
      {amount:'12000',count:6,mode:'zero' as const},
      {amount:'12000',count:6,mode:'flat' as const,rate:'12',ratePeriod:'year' as const,fee:'0'},
      {amount:'12000',count:12,mode:'reducing' as const,rate:'12',ratePeriod:'year' as const},
      {amount:'12000',mode:'custom' as const,custom:'2027-01-10,4000,4000,0,0\n2027-02-10,4000,4000,0,0\n2027-03-10,4000,4000,0,0'},
    ]){
      const {preview,saved}=save('installmentPurchase',patch)
      expect(saved.terms.rows).toEqual(preview.rows)
    }
  })
  it('reduces remaining principal after a partial 1,000 payment',()=>{
    const {result,events}=save('installmentPurchase',{amount:'12000',count:6,mode:'zero'})
    const paid=preparePlanning(result.data,ws,{kind:'payment',eventId:'plan-1:1',id:'pay-1',amount:100000,date:today,methodId:'cash'},today)
    const nextEvents=buildOccurrences(paid.data,ws,today)
    const summary=planDebtSummary(paid.data.plans[0],nextEvents)
    expect(summary.remainingScheduled).toBe(1100000)
    expect(summary.remainingPrincipal).toBe(1100000)
    expect(summary.nextAmount).toBe(100000)
    const report=reportModel(paid.entries.map(e=>e.entry),paid.data,nextEvents,today,today,today)
    expect(report.parts.principal).toBe(100000)
    const forecast=forecastPreview(nextEvents,paid.data.entries,ws.finance,today,2)
    expect(forecast[0].scheduledOut+forecast[1].scheduledOut).toBeGreaterThan(0)
    void events
  })
})
