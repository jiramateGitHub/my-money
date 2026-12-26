import { describe,it,expect } from 'vitest'
import { seedWorkspace } from '../settings/schema'
import { cashTotals } from '../transactions/domain'
import { auditNew,buildOccurrences,emptyPlanning,forecastPreview,makeSchedule } from './domain'
import { initializeApp,deleteApp } from 'firebase/app'
import { doc,getFirestore,writeBatch } from 'firebase/firestore'
import { originFromScenario } from './originForm'
import { applyScenario,scenarioProceeds,validatedScenario } from './scenarios'
import { preparePlanning } from './repository'

const today='2026-12-10'
const ws=seedWorkspace('2026-12')

describe('scenario simulation',()=>{
  it('adds cash advance proceeds without changing earned income or baseline data',()=>{
    const baseline=emptyPlanning()
    const scenario={...auditNew(),id:'loan-1',name:'ทดลองถอน',kind:'cashAdvance' as const,convertedId:null,payload:{mode:'zero',amount:3000000,purchaseAmount:3000000,count:12,first:'2027-01-10',date:today,fee:90000,feeSettlement:'withheld',debtType:'loan',categoryId:'shopping'}}
    expect(scenarioProceeds(scenario)).toBe(2910000)
    const simulated=applyScenario(baseline,scenario)
    expect(baseline.plans).toEqual([])
    expect(baseline.entries).toEqual([])
    const totals=cashTotals(simulated.entries,today)
    expect(totals.actualEarned).toBe(0)
    expect(totals.cashIn).toBe(2910000)
    const events=buildOccurrences(simulated,ws,today)
    expect([...events.values()].filter(e=>e.kind==='installment')).toHaveLength(12)
    expect([...events.values()].find(e=>e.kind==='installment')?.amount).toBe(250000)
  })
  it('cancels only eligible future installments for settlement',()=>{
    const plan={...auditNew(),id:'debt',kind:'installment' as const,name:'ผ่อน',categoryId:'shopping',subcategoryId:null,methodId:null,provider:'',note:'',status:'active' as const,inactiveFrom:null,terms:makeSchedule({mode:'zero',amount:1200000,principal:null,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today)}
    const data={...emptyPlanning(),plans:[plan]}
    const scenario={...auditNew(),id:'set-1',name:'ปิดหนี้',kind:'settlement' as const,convertedId:null,payload:{planId:'debt',date:'2027-03-01',payoffMinor:800000,feeMinor:0,categoryId:'shopping'}}
    const simulated=applyScenario(data,scenario,buildOccurrences(data,ws,today),today)
    expect(data.adjustments).toEqual([])
    const events=buildOccurrences(simulated,ws,today)
    expect(events.get('debt:1')?.cancelled).toBe(false)
    expect(events.get('debt:3')?.cancelled).toBe(true)
    expect(simulated.entries[0].amountMinor).toBe(800000)
  })
  it('prepares a Firestore-safe payload for each mode without sending a write',async()=>{
    const app=initializeApp({projectId:'demo-finance-test'},'validation')
    try{
      const db=getFirestore(app)
      for(const mode of ['zero','flat','reducing','custom','fixed']){
        const input={...auditNew(),id:'loan',name:'Loan',kind:'cashAdvance' as const,convertedId:null,
          payload:{amount:1200000,first:'2027-01-10',mode,count:6,fee:50000,feeSettlement:'withheld',custom:'2027-01-10,12000',installmentAmount:mode==='fixed'?210000:undefined}}
        const checked=validatedScenario(input)
        expect(()=>writeBatch(db).set(doc(db,'scenarios/loan'),checked)).not.toThrow()
        const restored=originFromScenario(checked)
        expect(restored.amount).toBe('12000.00')
        expect(restored.fee).toBe('500.00')
        const plan=applyScenario(emptyPlanning(),checked).plans[0]
        if(plan.kind!=='installment')throw Error('missing installment')
        expect(plan.terms.rows).toHaveLength(mode==='custom'?1:6)
        expect(plan.terms.rows[0].amountMinor).toBe(mode==='custom'?1200000:mode==='fixed'?210000:200000)
      }
    }finally{await deleteApp(app)}
  })
  it('includes a partially paid and rescheduled installment in a payoff without spending the living budget',()=>{
    const plan={...auditNew(),id:'debt',kind:'installment' as const,name:'ผ่อน',categoryId:'shopping',subcategoryId:null,methodId:null,provider:'',note:'',status:'active' as const,inactiveFrom:null,terms:makeSchedule({mode:'zero',amount:1200000,principal:null,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today)}
    const paid=preparePlanning({...emptyPlanning(),plans:[plan]},ws,{kind:'payment',eventId:'debt:1',id:'paid',date:today,methodId:'cash',amount:100000},today).data
    const data=preparePlanning(paid,ws,{kind:'adjust',eventId:'debt:1',due:'2027-01-12',amount:null},today).data
    const scenario={...auditNew(),id:'payoff',name:'ปิดหนี้',kind:'settlement' as const,convertedId:null,payload:{planId:'debt',date:today,payoffMinor:1050000,feeMinor:0,categoryId:'shopping'}}
    const events=buildOccurrences(data,ws,today)
    const simulated=applyScenario(data,scenario,events,today)
    const after=buildOccurrences(simulated,ws,today)
    expect(events.get('debt:1')?.cashRemaining).toBe(100000)
    expect(after.get('debt:1')?.cashRemaining).toBe(0)
    expect(after.get('debt:1')?.paid).toBe(100000)
    const finance={...ws.finance,livingMinor:2000000}
    const beforeRow=forecastPreview(events,data.entries,finance,today,1)[0]
    const afterRow=forecastPreview(after,simulated.entries,finance,today,1)[0]
    expect(afterRow.living).toBe(beforeRow.living)
    expect(beforeRow.remaining-afterRow.remaining).toBe(1050000)
  })
  it('never uses the full price as a missing fixed payment and reopens saved custom rows',()=>{
    const item={...auditNew(),id:'old',kind:'installment' as const,name:'Legacy',convertedId:null,
      payload:{mode:'fixed',amount:1200000,count:6,first:'2027-01-10'}}
    expect(originFromScenario(item).installmentAmount).toBe('')
    expect(()=>validatedScenario(item)).toThrow()
    const custom={...item,payload:{...item.payload,mode:'custom',rows:[{dueDate:'2027-01-10',amountMinor:1200000}]}}
    expect(applyScenario(emptyPlanning(),validatedScenario(custom)).plans).toHaveLength(1)
  })
  it('fails gracefully for incomplete scenario payloads',()=>{
    const scenario={...auditNew(),id:'bad',name:'ไม่ครบ',kind:'installment' as const,convertedId:null,payload:{}}
    expect(applyScenario(emptyPlanning(),scenario).plans).toEqual([])
  })
  it('keeps an idempotent origin retry from creating a second plan',()=>{
    const first=preparePlanning(emptyPlanning(),{...ws,methods:{...ws.methods,items:[...ws.methods.items,{id:'card',name:'บัตร',kind:'credit',provider:'',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}}]}},
      {kind:'origin',purchaseId:'buy-1',purchase:{date:today,month:'2026-12',title:'โทรศัพท์',type:'expense',amountMinor:1200000,status:'settled',categoryId:'shopping',subcategoryId:null,paymentMethodId:'card',treatment:'installmentPurchase',cardId:null,billingMonth:null,cardDue:null,occurrenceId:null,planId:null,statementId:null,originPlanId:'plan-1',tripId:null,planningRelevant:true,note:'',importKey:null},
      plan:{...auditNew(),id:'plan-1',kind:'installment',name:'โทรศัพท์',categoryId:'shopping',subcategoryId:null,methodId:'card',provider:'',note:'',status:'active',inactiveFrom:null,terms:{...makeSchedule({mode:'zero',amount:1200000,principal:null,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today),originTransactionId:'buy-1'}}},today)
    const again=preparePlanning(first.data,{...ws,methods:{...ws.methods,items:[...ws.methods.items,{id:'card',name:'บัตร',kind:'credit',provider:'',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}}]}},
      {kind:'origin',purchaseId:'buy-1',purchase:first.data.entries[0],plan:first.data.plans[0]},today)
    expect(again.writes).toEqual([])
    expect(again.data.plans).toHaveLength(1)

  })
})
