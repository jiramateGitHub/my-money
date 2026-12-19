import { describe,expect,it } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import type { Trip } from '../settings/schema'
import { defaultTransferId,orderedEntryTrips,initialEntryDraft,draftAfterTypeChange,draftAfterTreatmentChange } from './entryPresentation'
import { makeFields,repeatDraft } from './domain'
import type { Entry } from './domain'

const today='2026-12-11'
describe('entry presentation defaults',()=>{
  it('defaults new income and expense to active transfer, not cash or credit',()=>{
    const ws=seedWorkspace('2026-12')
    expect(initialEntryDraft(ws,'expense',undefined,today).paymentMethodId).toBe('bank')
    expect(initialEntryDraft(ws,'income',undefined,today).paymentMethodId).toBe('bank')
    ws.methods.items.find(m=>m.id==='bank')!.archived=true
    expect(defaultTransferId(ws)).toBeNull()
    ws.methods.items.push({id:'custom',name:'โอนเงิน',kind:'bank',provider:'',color:'#6366f1',sortOrder:3,archived:false})
    expect(defaultTransferId(ws)).toBe('custom')
  })
  it('preserves old and repeated method values including explicit null',()=>{
    const ws=seedWorkspace('2026-12')
    for(const paymentMethodId of ['cash',null]){
      const fields=makeFields({...initialEntryDraft(ws,'expense',undefined,today),title:'QA',categoryId:'food',amountMinor:100,paymentMethodId},ws,undefined,today)
      const original:Entry={...fields,id:'qa',schemaVersion:1,revision:1,createdAt:Timestamp.fromMillis(0),updatedAt:Timestamp.fromMillis(0),deletedAt:null}
      expect(initialEntryDraft(ws,'expense',original,today).paymentMethodId).toBe(paymentMethodId)
      expect(repeatDraft(original,ws,today).paymentMethodId).toBe(paymentMethodId)
    }
  })
  it('uses the remembered trip only for new expenses and only while it is active',()=>{
    const ws=seedWorkspace('2026-12')
    ws.trips.items.push({id:'active',name:'Active',startDate:null,archived:false})
    const fresh=initialEntryDraft(ws,'expense',undefined,today,'active')
    expect(fresh.tripId).toBe('active')
    expect(initialEntryDraft(ws,'income',undefined,today,'active').tripId).toBeNull()
    const fields=makeFields({...fresh,tripId:null,title:'QA',categoryId:'food',amountMinor:100},ws,undefined,today)
    const original:Entry={...fields,id:'qa',schemaVersion:1,revision:1,createdAt:Timestamp.fromMillis(0),updatedAt:Timestamp.fromMillis(0),deletedAt:null}
    expect(initialEntryDraft(ws,'expense',original,today,'active').tripId).toBeNull()
    ws.trips.items[0].archived=true
    expect(initialEntryDraft(ws,'expense',undefined,today,'active').tripId).toBeNull()
    expect(initialEntryDraft(ws,'expense',undefined,today,'missing').tripId).toBeNull()
  })
  it('requires explicit card selection and preserves ordinary user choice on type change',()=>{
    const ws=seedWorkspace('2026-12')
    const fresh=initialEntryDraft(ws,'expense',undefined,today)
    expect(draftAfterTreatmentChange('cardPurchase',fresh,'bank').paymentMethodId).toBeNull()
    const card={...fresh,treatment:'cardPurchase' as const,paymentMethodId:'credit'}
    expect(draftAfterTreatmentChange('ordinary',card,'bank').paymentMethodId).toBe('bank')
    expect(draftAfterTypeChange('income',card,'bank').paymentMethodId).toBe('bank')
    expect(draftAfterTypeChange('income',{...fresh,paymentMethodId:null},'bank').paymentMethodId).toBeNull()
    expect(draftAfterTreatmentChange('loanProceeds',{...fresh,paymentMethodId:'cash'},'bank').paymentMethodId).toBe('cash')
  })
  it('sorts dated active trips newest first, no-date last, original archived last, without mutating master',()=>{
    const trip=(id:string,startDate:string|null,archived=false):Trip=>({id,name:'QA',startDate,archived})
    const trips=[trip('old','2025-01-01'),trip('archive','2027-01-01',true),trip('none',null),trip('new','2026-12-01'),trip('hidden','2026-12-10',true)]
    expect(orderedEntryTrips(trips).map(t=>t.id)).toEqual(['new','old','none'])
    expect(orderedEntryTrips(trips,'archive').map(t=>t.id)).toEqual(['new','old','none','archive'])
    expect(trips.map(t=>t.id)).toEqual(['old','archive','none','new','hidden'])
  })
})
