import { collection, doc, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, where } from 'firebase/firestore'
import type { QueryDocumentSnapshot } from 'firebase/firestore'
import { ownerDb } from '../../lib/firestore'
import { bangkokToday } from '../../lib/dates'
import { linked, isPlanningRelevant, transactionFields, transactionSchema } from './domain'
import type { Entry, EntryFields } from './domain'

export const transactionsKey=(uid:string,month:string)=>['uid',uid,'transactions',month] as const
export async function loadMonth(uid:string,month:string,signal?:AbortSignal):Promise<Entry[]>{
  const db=ownerDb(uid),ref=collection(db,'users',uid,'transactions')
  const entries:Entry[]=[]
  let cursor:QueryDocumentSnapshot|undefined
  while(true){
    signal?.throwIfAborted()
    const page=await getDocsFromServer(query(ref,where('deletedAt','==',null),where('month','==',month),orderBy('date','desc'),...(cursor?[startAfter(cursor)]:[]),limit(200)))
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
  return runTransaction(db,async tx=>{
    const snapshot=await tx.get(ref)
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
    const cycles=new Map<string,{cardId:string;billingMonth:string;cardDue:string}>()
    for(const entry of [previous,change.remove?undefined:fields]){
      if(entry?.treatment==='cardPurchase'&&entry.cardId&&entry.billingMonth&&entry.cardDue)cycles.set(entry.cardId+':'+entry.billingMonth,{cardId:entry.cardId,billingMonth:entry.billingMonth,cardDue:entry.cardDue})
    }
    const guards=await Promise.all([...cycles].map(async ([key,cycle])=>{
      const statement=await tx.get(doc(db,root+'/statements/'+key))
      if(statement.exists())throw new Error('รอบบัตรนี้มีใบแจ้งยอดแล้ว กรุณาจัดการผ่าน Planning')
      const guard=doc(db,root+'/adjustments/card-guard:'+key)
      return {guard,snapshot:await tx.get(guard),cycle,key}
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
    return next
  })
}
