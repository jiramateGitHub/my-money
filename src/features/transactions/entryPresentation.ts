import { bangkokToday } from '../../lib/dates'
import { compareTripsByStartDate } from '../settings/schema'
import type { Trip, Workspace } from '../settings/schema'
import type { Entry, EntryDraft } from './domain'

// Only choose an active bank transfer master; never substitute cash or credit.
export function defaultTransferId(workspace:Workspace):string|null {
  const active=workspace.methods.items.filter(m=>!m.archived&&m.kind==='bank')
  return active.find(m=>m.id==='bank')?.id??active.find(m=>m.name.trim()==='โอนเงิน')?.id??null
}

export function orderedEntryTrips(trips:readonly Trip[],originalTripId?:string|null):Trip[] {
  return trips.filter(t=>!t.archived||t.id===originalTripId).sort((a,b)=>
    Number(a.archived)-Number(b.archived)||compareTripsByStartDate(a,b))
}

export function initialEntryDraft(workspace:Workspace,type:Entry['type'],original?:Entry,today=bangkokToday(),lastExpenseTripId?:string|null):EntryDraft {
  if(original)return {type:original.type,title:original.title,date:original.date,amountMinor:original.amountMinor,categoryId:original.categoryId,subcategoryId:original.subcategoryId,paymentMethodId:original.paymentMethodId,status:original.status,treatment:original.treatment,note:original.note,tripId:original.tripId??null}
  const tripId=type==='expense'?workspace.trips.items.find(trip=>trip.id===lastExpenseTripId&&!trip.archived)?.id:null
  return {type,title:'',date:today,amountMinor:0,categoryId:'',subcategoryId:null,paymentMethodId:defaultTransferId(workspace),status:'settled',treatment:'ordinary',note:'',tripId:tripId??null}
}

// A type change keeps a valid ordinary choice (including explicit no-method).
// Switching from credit to ordinary cannot retain the credit master.
export function draftAfterTypeChange(type:Entry['type'],draft:EntryDraft,transferId:string|null):Partial<EntryDraft> {
  return {type,categoryId:'',subcategoryId:null,treatment:'ordinary',paymentMethodId:draft.treatment==='cardPurchase'?transferId:draft.paymentMethodId,tripId:null}
}

export function draftAfterTreatmentChange(treatment:Entry['treatment'],draft:EntryDraft,transferId:string|null):Partial<EntryDraft> {
  return {treatment,paymentMethodId:treatment==='cardPurchase'?null:draft.treatment==='cardPurchase'?transferId:draft.paymentMethodId}
}
