import { useState } from 'react'
import { useDiscardMessage } from '../../components/useDiscardMessage'
import { AmountField } from '../../components/AmountField'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { bangkokToday,dateAt,shiftMonth,dateLabel } from '../../lib/dates'
import { minorInput,money,parseMinor } from '../../lib/money'
import { sumMinor } from '../transactions/domain'
import type { PaymentMethod } from '../settings/schema'
import { auditNew,statementTotal } from './domain'
import type { Occurrence,PlanningData,Statement } from './domain'
export function StatementEditor({card,data,events,original,initialMonth,save,onClose}:{card:PaymentMethod;data:PlanningData;events:Map<string,Occurrence>;original?:Statement;initialMonth?:string;save:(s:Statement)=>Promise<void>;onClose:()=>void}){
 const [month,setMonth]=useState(original?.billingMonth??initialMonth??bangkokToday().slice(0,7))
 const dueFor=(m:string)=>dateAt(card.card!.payDay>card.card!.cutDay?m:shiftMonth(m,1),card.card!.payDay)
 const recordedFor=(m:string)=>sumMinor(data.entries.filter(e=>!e.deletedAt&&e.cardId===card.id&&e.billingMonth===m&&e.treatment==='cardPurchase').map(e=>e.amountMinor))
 const [due,setDue]=useState(original?.dueDate??events.get(card.id+':'+month)?.date??dueFor(month))
 const [purchases,setPurchases]=useState(minorInput(original?.purchasesMinor??recordedFor(month)))
 const [fees,setFees]=useState(minorInput(original?.feesMinor??0))
 const [external,setExternal]=useState(minorInput((original?.openingBalanceMinor??0)-sumMinor(original?.carriedFrom.map(c=>c.amountMinor)??[])))
 const [minimum,setMinimum]=useState(minorInput(original?.minimumMinor??null))
 const [planned,setPlanned]=useState(minorInput(original?.plannedPaymentMinor??null))
 const [covered,setCovered]=useState(original?.covered.map(c=>c.occurrenceId)??[])
 const [carry,setCarry]=useState<Record<string,string>>(Object.fromEntries(original?.carriedFrom.map(c=>[c.statementId,minorInput(c.amountMinor)])??[]))
 const [note,setNote]=useState(original?.note??'')
 const id=card.id+':'+month
 const choices=[...events.values()].filter(e=>e.ownerId&&e.cardId===card.id&&!e.historical&&!e.cancelled&&!e.directPaid&&(!e.coveredBy||e.coveredBy===id)&&e.date.slice(0,7)===due.slice(0,7))
 const sources=[...events.values()].filter(e=>e.statement&&e.cardId===card.id&&e.statement.billingMonth<month&&(e.remaining>0||original?.carriedFrom.some(c=>c.statementId===e.id)))
 function value():Statement{
  const carriedFrom=Object.entries(carry).filter(([,v])=>v.trim()&&parseMinor(v)>0).map(([statementId,v])=>({statementId,amountMinor:parseMinor(v)}))
  return {...auditNew(),id,cardId:card.id,billingMonth:month,dueDate:due,purchasesMinor:parseMinor(purchases),feesMinor:parseMinor(fees),openingBalanceMinor:parseMinor(external)+sumMinor(carriedFrom.map(c=>c.amountMinor)),carriedFrom,minimumMinor:minimum.trim()?parseMinor(minimum):null,plannedPaymentMinor:planned.trim()?parseMinor(planned):null,covered:covered.map(id=>{const e=choices.find(e=>e.id===id);if(!e)throw Error('ตรวจสอบงวดที่เลือกอีกครั้ง');return {occurrenceId:id,amountMinor:e.amount}}),note,revision:original?.revision??1}
 }
 let total:string='—';try{total=money(statementTotal(value()))}catch{/* incomplete form */}
 return <Editor validateFields discardMessage={useDiscardMessage(month,due,purchases,fees,external,minimum,planned,covered,carry,note)} title={original?'แก้ไขใบแจ้งยอด':'ยืนยันใบแจ้งยอด'} description={card.name+' · ยืนยันยอดจากใบแจ้งยอดจริง ไม่สร้างรายการจ่าย'} onClose={onClose} onSave={()=>save(value())}>
 <div className="form-grid">
 <DatePicker label="เดือนตัดรอบ" mode="month" value={month} disabled={Boolean(original)} onChange={m=>{setMonth(m);setDue(events.get(card.id+':'+m)?.date??dueFor(m));setPurchases(minorInput(recordedFor(m)));setCovered([]);setCarry({})}}/>
 <DatePicker label="วันครบกำหนดจริง" value={due} onChange={d=>{setDue(d);setCovered([])}}/>
 <div className="full"><AmountField label="ยอดซื้ออื่น (รวมที่บันทึกแล้ว)" allowZero initialFocus value={purchases} onChange={setPurchases}/><span className="small muted">ยอดซื้อที่บันทึกในรอบ {money(recordedFor(month))}</span></div>
 <AmountField label="ค่าธรรมเนียม / ดอกเบี้ย" allowZero value={fees} onChange={setFees}/>
 <AmountField label="ยอดยกมาจากภายนอก" allowZero value={external} onChange={setExternal}/>
 <AmountField label="ยอดขั้นต่ำ (ไม่บังคับ)" required={false} value={minimum} onChange={setMinimum}/>
 <AmountField label="วางแผนจ่าย (ไม่บังคับ)" required={false} value={planned} onChange={setPlanned}/>
 <div className="full subsection"><h3>งวดที่รวมในใบนี้</h3>{choices.length?choices.map(e=><label className="checkline" key={e.id}><input type="checkbox" checked={covered.includes(e.id)} onChange={v=>setCovered(old=>v.target.checked?[...old,e.id]:old.filter(id=>id!==e.id))}/><span>{e.name} · {dateLabel(e.date)} · {money(e.amount)}</span></label>):<p className="small muted">ไม่มีงวดที่พร้อมรวม</p>}</div>
 {sources.length>0&&<div className="full subsection"><h3>ยอดยกมาจากใบก่อน</h3><p className="small muted">ยอดที่โอนจะลดภาระใบเดิม ไม่ใช่การจ่ายเงินจริง</p>{sources.map(e=><AmountField key={e.id} label={e.billingMonth+' · ค้าง '+money(e.remaining+(original?.carriedFrom.find(c=>c.statementId===e.id)?.amountMinor??0))} required={false} value={carry[e.id]??''} onChange={v=>setCarry(old=>({...old,[e.id]:v}))}/>)}</div>}
 <label className="field full">หมายเหตุ<textarea rows={2} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
 <div className="full suggestion"><strong>ยอดใบแจ้งยอด</strong><strong>{total}</strong></div>
 </div></Editor>
}
