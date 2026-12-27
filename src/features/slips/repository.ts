import { collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, serverTimestamp, where } from 'firebase/firestore'
import type { Firestore, Transaction } from 'firebase/firestore'
import { ownerDb } from '../../lib/firestore'
import { measure } from '../../lib/queryMetrics'
import { transactionSchema, type Entry } from '../transactions/domain'

const guard=(db:Firestore,uid:string,hash:string)=>doc(db,'users/'+uid+'/slipReferences/'+hash)

// Call after other reads, inside the ledger/payment transaction. Soft deletion keeps the reservation.
export async function claimSlip(tx:Transaction,db:Firestore,uid:string,hash:string,transactionId:string){
  const ref=guard(db,uid,hash)
  const existing=await tx.get(ref)
  measure('slip reference',1,1)
  if(existing.exists())throw Error('เลขที่รายการนี้เคยบันทึกแล้ว รวมถึงรายการที่ลบไปแล้ว')
  tx.set(ref,{transactionId})
}

export async function checkSlip(uid:string,hash:string,date:string,amount:number){
  const db=ownerDb(uid)
  const snap=await getDocFromServer(guard(db,uid,hash))
  measure('slip reference',1,1)
  if(snap.exists())return {duplicate:true,matches:[]}
  const rows=await getDocsFromServer(query(collection(db,'users',uid,'transactions'),where('date','==',date),where('amountMinor','==',amount)))
  measure('slip matches',1,Math.max(1,rows.size))
  const matches=rows.docs.map(s=>transactionSchema.parse({...s.data(),id:s.id})).filter(e=>!e.deletedAt)
  return {duplicate:matches.some(e=>e.slipHash===hash),matches}
}

export async function linkSlip(uid:string,hash:string,time:string,entry:Entry){
  const db=ownerDb(uid)
  await runTransaction(db,async tx=>{
    const ref=doc(db,'users/'+uid+'/transactions/'+entry.id)
    const snap=await tx.get(ref)
    const current=transactionSchema.parse({...snap.data(),id:snap.id})
    if(current.deletedAt||current.slipHash||current.status!=='settled'||current.treatment!=='ordinary'||
       current.revision!==entry.revision||current.date!==entry.date||current.amountMinor!==entry.amountMinor)
      throw Error('รายการเปลี่ยนไป กรุณาตรวจสอบอีกครั้ง')
    await claimSlip(tx,db,uid,hash,entry.id)
    tx.update(ref,{slipHash:hash,...(time?{slipTime:time}:{}),revision:current.revision+1,updatedAt:serverTimestamp()})
  })
}
