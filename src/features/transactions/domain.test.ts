import { describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import { calendarMonth } from './calendar'
import { cardCycle, cashTotals, csvText, filterEntries, makeFields, monthsInRange, repeatChoices, repeatDraft, suggestCategory, transactionSchema } from './domain'
import type { Entry, EntryDraft } from './domain'

const today='2026-12-09'
function workspace(){
  const data=seedWorkspace('2026-12')
  data.categories.items.find(c=>c.id==='food')!.children=[{id:'drink',name:'เครื่องดื่ม',sortOrder:0,archived:false}]
  data.methods.items.push({id:'card',name:'บัตรทดสอบ',kind:'credit',provider:'',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}})
  return data
}
const draft=(changes:Partial<EntryDraft>={}):EntryDraft=>({type:'expense',title:'กาแฟ',date:today,amountMinor:6500,categoryId:'food',subcategoryId:'drink',paymentMethodId:'cash',status:'settled',treatment:'ordinary',note:'',...changes})
function entry(changes:Partial<EntryDraft>={},id='a'):Entry{
  return {...makeFields(draft(changes),workspace(),undefined,today),id,schemaVersion:1,revision:1,createdAt:Timestamp.fromMillis(0),updatedAt:Timestamp.fromMillis(0),deletedAt:null}
}
describe('transaction rules',()=>{
  it('reconciles daily cash before pagination without charging purchases twice',()=>{
    const entries:Entry[]=[
      ...Array.from({length:51},(_,i)=>entry({amountMinor:101},String(i))),
      entry({treatment:'cardPurchase',paymentMethodId:'card'},'credit'),
      {...entry({},'contract'),treatment:'installmentPurchase'},
      {...entry({date:'2026-12-08'},'payment'),occurrenceId:'card:2026-12'},
      entry({type:'income',categoryId:'extra',subcategoryId:null,treatment:'loanProceeds'},'loan'),
      entry({status:'pending',date:'2026-12-10'},'later'),
      {...entry({},'removed'),deletedAt:Timestamp.fromMillis(1)},
    ]
    const days=calendarMonth(entries,'2026-12',today)
    expect(days[8]).toMatchObject({cashOut:5151,actualEarned:0,cashIn:6500,cardPurchases:6500,installmentPurchases:6500})
    expect(days[7].cashOut).toBe(6500)
    expect(days[9]).toMatchObject({pendingExpense:6500,cashOut:0})
    expect(days.flatMap(d=>d.rows)).toHaveLength(entries.length-1)
    for(const key of ['cashIn','cashOut','actualEarned','pendingExpense'] as const){
      expect(days.reduce((sum,d)=>sum+d[key],0)).toBe(cashTotals(entries,today)[key])
    }
    expect(calendarMonth(entries,'2024-02',today)).toHaveLength(29)
    expect(calendarMonth(entries,'2026-02',today).flatMap(d=>d.rows)).toEqual([])
  })
  it('creates ordinary fields and preserves integer amounts',()=>{const e=entry();expect(e.month).toBe('2026-12');expect(e.amountMinor).toBe(6500);expect(e.planningRelevant).toBe(false);expect(transactionSchema.parse(e)).toEqual(e)})
  it('assigns trips optionally and filters by stable ID',()=>{
    const ws=workspace()
    ws.trips.items=[{id:'a',name:'QA trip',startDate:null,archived:false},{id:'b',name:'QA trip',startDate:null,archived:false}]
    const first={...entry(),...makeFields(draft({tripId:'a'}),ws,undefined,today)}
    const second={...entry({},'b'),...makeFields(draft({tripId:'b'}),ws,undefined,today)}
    const plain=entry({},'c')
    const f={start:'2026-12-01',end:today,type:'',status:'',categoryId:'',subcategoryId:'',search:'',tripId:'a'}
    expect(filterEntries([first,second,plain],f,ws)).toEqual([first])
    expect(filterEntries([first,second,plain],{...f,tripId:':none'},ws)).toEqual([plain])
    expect(filterEntries([first,second,plain],{...f,tripId:'',search:'QA trip'},ws)).toHaveLength(2)
    expect(repeatDraft(first,ws,today).tripId).toBeUndefined()
    expect(()=>makeFields(draft({tripId:'missing'}),ws,undefined,today)).toThrow()
  })
  it('rejects zero and negative amounts',()=>{for(const amountMinor of [0,-1])expect(()=>entry({amountMinor})).toThrow()})
  it('rejects future settled, permits pending',()=>{expect(()=>entry({date:'2026-12-10'})).toThrow();expect(entry({date:'2026-12-10',status:'pending'}).planningRelevant).toBe(true)})
  it('rejects invalid dates and category type',()=>{expect(()=>entry({date:'2026-02-30'})).toThrow();expect(()=>entry({type:'income'})).toThrow()})
  it('validates child belongs to category',()=>expect(()=>entry({categoryId:'home'})).toThrow())
  it('requires card for purchase and forbids card in ordinary',()=>{expect(()=>entry({treatment:'cardPurchase'})).toThrow();expect(()=>entry({paymentMethodId:'card'})).toThrow()})
  it('requires real expense for card purchase',()=>expect(()=>entry({status:'pending',treatment:'cardPurchase',paymentMethodId:'card'})).toThrow())
  it('calculates cut inclusive and next cycle',()=>{expect(cardCycle('2026-12-05',{cutDay:5,payDay:25})).toEqual({billingMonth:'2026-12',cardDue:'2026-12-25'});expect(cardCycle('2026-12-06',{cutDay:5,payDay:25})).toEqual({billingMonth:'2027-01',cardDue:'2027-01-25'})})
  it('handles next-month payment and February',()=>{expect(cardCycle('2026-02-28',{cutDay:31,payDay:15})).toEqual({billingMonth:'2026-02',cardDue:'2026-03-15'});expect(cardCycle('2026-12-26',{cutDay:25,payDay:10}).cardDue).toBe('2027-02-10')})
  it('preserves original card cycle if config changes',()=>{const original=entry({treatment:'cardPurchase',paymentMethodId:'card'});const ws=workspace();ws.methods.items.at(-1)!.card!.cutDay=30;expect(makeFields(draft({treatment:'cardPurchase',paymentMethodId:'card'}),ws,original,today).cardDue).toBe(original.cardDue)})
  it('excludes card purchases and loans from earned/cash out',()=>{const entries=[entry({amountMinor:10000}),entry({treatment:'cardPurchase',paymentMethodId:'card',amountMinor:50000},'b'),entry({type:'income',categoryId:'salary',subcategoryId:null,amountMinor:20000},'c'),entry({type:'income',categoryId:'extra',subcategoryId:null,treatment:'loanProceeds',amountMinor:30000},'d'),entry({status:'pending',amountMinor:1000},'e')];expect(cashTotals(entries,today)).toEqual({actualEarned:20000,cashIn:50000,cashOut:10000,cardPurchases:50000,installmentPurchases:0,pendingIncome:0,pendingExpense:1000})})
  it('ignores deleted pending records and parses them',()=>{const e={...entry({status:'pending'}),deletedAt:Timestamp.now(),planningRelevant:false};expect(transactionSchema.parse(e)).toEqual(e);expect(cashTotals([e],today).pendingExpense).toBe(0)})
  it('matches name normalization and requires explicit application',()=>{const e=entry({title:'Cafe  Test'});expect(suggestCategory([e],workspace(),'expense',' cafe test ')).toEqual({categoryId:'food',subcategoryId:'drink'});expect(suggestCategory([e],workspace(),'income','cafe test')).toBeNull()})
  it('repeats only reusable entries and strips note/link identity',()=>{const e=entry({note:'private test note'});const ws=workspace();expect(repeatChoices([e,{...e,id:'b'},{...e,id:'p',status:'pending'}],ws,'expense')).toHaveLength(1);const next=repeatDraft(e,ws,'2026-12-10');expect(next.note).toBe('');expect(next.date).toBe('2026-12-10');expect(next).not.toHaveProperty('id');ws.categories.items.find(c=>c.id==='food')!.archived=true;expect(repeatChoices([e],ws,'expense')).toEqual([])})
  it('filters by exact range, type and normalized search',()=>{const e=entry({title:'Cafe Test'});const f={start:'2026-12-01',end:today,type:'expense',status:'settled',categoryId:'food',subcategoryId:'drink',search:'cafe เครื่องดื่ม'};expect(filterEntries([e],f,workspace())).toEqual([e]);expect(filterEntries([e],{...f,end:'2026-12-08'},workspace())).toEqual([])})
  it('can show a trip outside the selected dates while respecting the other ledger filters',()=>{
    const ws=workspace()
    const older={...entry({date:'2025-01-03',title:'Trip meal'},'older'),tripId:'historical'}
    const otherTrip={...older,id:'other-trip',tripId:'another'}
    const pending={...older,id:'pending',status:'pending' as const}
    const otherTitle={...older,id:'other-title',title:'Hotel'}
    const deleted={...older,id:'deleted',deletedAt:Timestamp.now()}
    const filters={start:'2026-12-01',end:today,type:'',status:'settled',categoryId:'food',subcategoryId:'',search:'meal',tripId:'historical'}
    const rows=[older,otherTrip,pending,otherTitle,deleted]

    expect(filterEntries(rows,filters,ws)).toEqual([])
    expect(filterEntries(rows,filters,ws,true)).toEqual([older])
  })
  it('generates month keys crossing year',()=>{expect(monthsInRange('2026-11-30','2027-01-01')).toEqual(['2026-11','2026-12','2027-01']);expect(()=>monthsInRange(today,'2026-12-01')).toThrow()})
  it('exports UTF-8 CSV with formula and quote protection',()=>{const csv=csvText([entry({title:'=1+1',note:'say "hi"'})],workspace());expect(csv.startsWith('\uFEFF')).toBe(true);expect(csv).toContain('"\'=1+1"');expect(csv).toContain('"say ""hi"""');expect(csv).toContain('"65.00"')})
})
