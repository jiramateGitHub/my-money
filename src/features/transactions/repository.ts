import { collection, doc, getDocFromServer, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, where } from 'firebase/firestore'
import type { QueryConstraint, QueryDocumentSnapshot } from 'firebase/firestore'
import { measure } from '../../lib/queryMetrics'
import { ownerDb } from '../../lib/firestore'
import { tripsSchema } from '../settings/schema'
import { bangkokToday } from '../../lib/dates'
import { linked, isPlanningRelevant, transactionFields, transactionSchema, sumMinor } from './domain'
import type { Entry, EntryFields } from './domain'

export const transactionsKey=(uid:string,month:string)=>['uid',uid,'transactions',month] as const
export const tripTransactionsScope=(uid:string)=>['uid',uid,'tripTransactions'] as const
export const tripTransactionsKey=(uid:string,tripId:string)=>[...tripTransactionsScope(uid),tripId] as const

export function loadMonth(uid:string,month:string,signal?:AbortSignal){
  return loadEntries(uid,[where('deletedAt','==',null),where('month','==',month),orderBy('date','desc')],signal)
}
export function loadTripEntries(uid:string,tripId:string,signal?:AbortSignal){
  return loadEntries(uid,[where('tripId','==',tripId)],signal)
}
async function loadEntries(uid:string,constraints:QueryConstraint[],signal?:AbortSignal):Promise<Entry[]>{
  const db=ownerDb(uid),ref=collection(db,'users',uid,'transactions')
  const entries:Entry[]=[]
  let cursor:QueryDocumentSnapshot|undefined
  while(true){
    signal?.throwIfAborted()
    const page=await getDocsFromServer(query(ref,...constraints,...(cursor?[startAfter(cursor)]:[]),limit(200)))
    measure('ledger',1,Math.max(1,page.size))
    signal?.throwIfAborted()
    entries.push(...page.docs.map(snapshot=>transactionSchema.parse({...snapshot.data(),id:snapshot.id})))
    if(page.size<200)return entries
    cursor=page.docs.at(-1)
  }
}
export type EntryChange={id:string;fields:EntryFields;original?:Entry;remove?:boolean}
export async function saveEntry(uid:string,change:EntryChange):Promise<Entry>{
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาลองใหม่เมื่อออนไลน์')
  const fields=transactionFields.parse(change.fields)
  if(fields.planningRelevant!==isPlanningRelevant(fields))throw new Error('ข้อมูลสำหรับแผนไม่สอดคล้องกัน')
  if(!change.remove&&fields.status==='settled'&&fields.date>bangkokToday())throw new Error('วันที่ในอนาคตต้องรอดำเนินการ')
  if(fields.occurrenceId||fields.planId||fields.statementId||change.original&&linked(change.original))throw new Error('รายการที่เชื่อมแผนต้องจัดการจาก Planning')
  const db=ownerDb(uid),root='users/'+uid,ref=doc(db,root+'/transactions/'+change.id)
  // Confirmed cycles keep their statement amount immutable. Only load their
  // recorded purchases when a mutation actually touches such a cycle.
  const confirmed=new Map<string,{revision:number;recorded:number}>()
  const candidates=new Map<string,{cardId:string;billingMonth:string}>()
  for(const entry of [change.original,change.remove?undefined:fields]){
    if(entry?.treatment==='cardPurchase'&&entry.cardId&&entry.billingMonth)candidates.set(entry.cardId+':'+entry.billingMonth,{cardId:entry.cardId,billingMonth:entry.billingMonth})
  }
  for(const [key,cycle] of candidates){
    const statement=await getDocFromServer(doc(db,root+'/statements/'+key))
    measure('card checks',1,1)
    if(!statement.exists())continue
    const guard=await getDocFromServer(doc(db,root+'/adjustments/card-guard:'+key))
    measure('card checks',1,1)
    if(!guard.exists()||!Number.isInteger(guard.data()?.revision))throw Error('ข้อมูลรอบบัตรไม่พร้อม กรุณาตรวจใบแจ้งยอด')
    let recorded=0
    let cursor:QueryDocumentSnapshot|undefined
    while(true){
      const page=await getDocsFromServer(query(collection(db,'users',uid,'transactions'),where('cardId','==',cycle.cardId),where('billingMonth','==',cycle.billingMonth),...(cursor?[startAfter(cursor)]:[]),limit(200)))
      measure('card checks',1,Math.max(1,page.size))
      recorded=sumMinor([recorded,...page.docs.map(s=>transactionSchema.parse({...s.data(),id:s.id})).filter(e=>!e.deletedAt&&e.id!==change.id&&e.treatment==='cardPurchase').map(e=>e.amountMinor)])
      if(page.size<200)break
      cursor=page.docs.at(-1)
    }
    confirmed.set(key,{revision:Number(guard.data()?.revision),recorded})
  }
  let committedWrites=0
  const result=await runTransaction(db,async tx=>{
    committedWrites=0
    const snapshot=await tx.get(ref)
    measure('ledger save',1,1)
    const previous=snapshot.exists()?transactionSchema.parse({...snapshot.data(),id:snapshot.id}):undefined
    if(change.original){
      if(!previous||previous.deletedAt||previous.revision!==change.original.revision)throw new Error('รายการถูกเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่')
      if(linked(previous))throw new Error('รายการนี้เชื่อมแผนแล้ว')
    }else if(previous){
      // Same ID is reserved for one create attempt; a retry after acknowledged write is safe.
      const same=Object.entries(fields).every(([key,value])=>previous[key as keyof Entry]===value)
      if(same&&!previous.deletedAt)return previous
      throw new Error('รายการนี้มีอยู่แล้ว กรุณาโหลดใหม่')
    }
    if(!change.remove&&fields.tripId&&fields.tripId!==previous?.tripId){
      const master=await tx.get(doc(db,root+'/masters/trips'))
      measure('ledger save',1,1)
      if(!tripsSchema.parse(master.data()).items.some(t=>t.id===fields.tripId&&!t.archived))throw Error('ทริปไม่พร้อมใช้งาน กรุณาโหลดข้อมูลใหม่')
    }
    const cycles=new Map<string,{cardId:string;billingMonth:string;cardDue:string}>()
    for(const entry of [previous,change.remove?undefined:fields]){
      if(entry?.treatment==='cardPurchase'&&entry.cardId&&entry.billingMonth&&entry.cardDue)cycles.set(entry.cardId+':'+entry.billingMonth,{cardId:entry.cardId,billingMonth:entry.billingMonth,cardDue:entry.cardDue})
    }
    const guards=await Promise.all([...cycles].map(async ([key,cycle])=>{
      const statement=await tx.get(doc(db,root+'/statements/'+key))
      const guard=doc(db,root+'/adjustments/card-guard:'+key)
      const snapshot=await tx.get(guard)
      measure('ledger save',2,2)
      const check=confirmed.get(key)
      if(statement.exists()){
        if(!check||snapshot.data()?.revision!==check.revision)throw new Error('รอบบัตรเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่')
        const purchases=statement.data()?.purchasesMinor
        const added=!change.remove&&fields.cardId===cycle.cardId&&fields.billingMonth===cycle.billingMonth?fields.amountMinor:0
        if(typeof purchases!=='number'||!Number.isSafeInteger(purchases)||sumMinor([check.recorded,added])>purchases)throw new Error('ยอดซื้อที่บันทึกเกินยอดใบแจ้งยอด กรุณาตรวจสอบใบแจ้งยอดก่อน')
      }else if(check)throw Error('ใบแจ้งยอดเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่')
      return {guard,snapshot,cycle,key}
    }))
    const now=Timestamp.now()
    const next:Entry={...fields,id:change.id,schemaVersion:1,revision:(previous?.revision??0)+1,
      deletedAt:change.remove?now:null,createdAt:previous?.createdAt??now,updatedAt:now}
    if(change.remove)next.planningRelevant=false
    // A deleted document is excluded from every active query. Preserve other historical fields.
    if(change.remove)tx.update(ref,{deletedAt:serverTimestamp(),planningRelevant:false,revision:next.revision,updatedAt:serverTimestamp()})
    else if(previous)tx.update(ref,{...fields,revision:next.revision,updatedAt:serverTimestamp()})
    else tx.set(ref,{...fields,schemaVersion:1,revision:1,deletedAt:null,createdAt:serverTimestamp(),updatedAt:serverTimestamp()})
    for(const {guard,snapshot:old,cycle,key} of guards){
      if(old.exists())tx.update(guard,{revision:Number(old.data()?.revision??0)+1,updatedAt:serverTimestamp()})
      else tx.set(guard,{schemaVersion:1,occurrenceId:'card-guard:'+key,ownerId:cycle.cardId,originalDueDate:cycle.cardDue,originalAmountMinor:0,amountMinor:null,rescheduledDate:null,finalized:false,cancelled:false,revision:1,createdAt:serverTimestamp(),updatedAt:serverTimestamp()})
    }
    committedWrites=1+guards.length
    return next
  })
  measure('ledger save',0,0,committedWrites)
  return result
}
