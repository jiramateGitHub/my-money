import { AmountField } from '../../components/AmountField'
import { tripLabel } from '../settings/schema'
import { useMemo, useState, type ReactNode } from 'react'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { dateLabel } from '../../lib/dates'
import { money } from '../../lib/money'
import { dataError } from '../../lib/errors'
import type { Workspace } from '../settings/schema'
import { ScheduleTable } from './PlanEditor'
import type { Installment } from './domain'
import { schedulePreview } from './origin'
import { cashReceiveKinds, originTerms } from './originForm'
import type { OriginFormState } from './originForm'

const modes={zero:'ผ่อน 0%',fixed:'ยอดผ่อนตามธนาคาร',flat:'ดอกเบี้ยคงที่',reducing:'ลดต้นลดดอก',custom:'ตารางชำระเอง'}

export function OriginFields({workspace,kind,form,onChange,entry=false,titleField}:{entry?:boolean;workspace:Workspace;kind:'installmentPurchase'|'cashAdvance';form:OriginFormState;onChange:(patch:Partial<OriginFormState>)=>void;titleField?:ReactNode}){
  const [issue,setIssue]=useState('')
  const categories=workspace.categories.items.filter(c=>c.type==='expense'&&!c.archived)
  const category=categories.find(c=>c.id===form.categoryId)
  const cards=workspace.methods.items.filter(m=>!m.archived&&(kind==='cashAdvance'?m.kind==='credit'||m.kind==='other':m.kind==='credit'))
  const cashMethods=workspace.methods.items.filter(m=>!m.archived&&(cashReceiveKinds() as readonly string[]).includes(m.kind))
  const preview=useMemo(()=>{
    try{return schedulePreview(originTerms(form,kind))}catch{return null}
  },[form,kind])
  return <div className="form-grid origin-form">
    {titleField??<label className="field full">{kind==='cashAdvance'?'ชื่อรายการ':'สินค้าหรือรายการ'} *<input required maxLength={120} placeholder={kind==='cashAdvance'?'เช่น เงินกู้ซ่อมบ้าน':'เช่น โทรศัพท์มือถือ'} value={form.title} onChange={e=>onChange({title:e.target.value})}/></label>}
    <AmountField initialFocus={entry} label={kind==='cashAdvance'?'ยอดถอน (บาท)':'ยอดซื้อ (บาท)'} value={form.amount} onChange={amount=>onChange({amount})}/>
    <DatePicker label={kind==='cashAdvance'?'วันที่ถอน':'วันที่ซื้อ'} value={form.date} onChange={date=>onChange({date})}/>
    <div className="full"><SearchSelect label="หมวดหมู่" required value={form.categoryId} options={categories.map(c=>({value:c.id,label:c.icon+' '+c.name}))} onChange={categoryId=>onChange({categoryId,subcategoryId:''})}/></div>
    {kind==='installmentPurchase'&&(category?.children.filter(c=>!c.archived).length??0)>0&&<SearchSelect label="หมวดหมู่ย่อย" value={form.subcategoryId} options={[{value:'',label:'ไม่ระบุ'},...(category?.children.filter(c=>!c.archived).map(c=>({value:c.id,label:c.name}))??[])]} onChange={subcategoryId=>onChange({subcategoryId})}/>}
    <SearchSelect label={kind==='cashAdvance'?'บัตรหรือวงเงิน':'บัตรเครดิต'} required value={form.methodId} options={cards.map(m=>({value:m.id,label:m.name,search:m.provider}))} onChange={methodId=>onChange({methodId})}/>
    <SearchSelect label={kind==='cashAdvance'?'บัญชีที่รับเงิน':'บัญชีที่ใช้จ่าย'} value={form.receiveMethodId} options={cashMethods.map(m=>({value:m.id,label:m.name}))} onChange={receiveMethodId=>onChange({receiveMethodId})}/>
    {kind==='installmentPurchase'&&<AmountField required={false} label="เงินดาวน์ (บาท)" value={form.down} onChange={down=>onChange({down})}/>}
    {kind==='installmentPurchase'&&Number(form.down)>0&&<label className="checkline"><input type="checkbox" checked={form.downPaid} onChange={e=>onChange({downPaid:e.target.checked})}/>จ่ายเงินดาวน์แล้ววันนี้</label>}
    {kind==='installmentPurchase'&&<label className="field">งวดที่จ่ายก่อนเริ่มบันทึก<input type="number" min={0} max={60} value={form.prior??0} onChange={e=>onChange({prior:Number(e.target.value)})}/></label>}
    <label className="field">จำนวนงวด *<input type="number" min={1} max={60} required value={form.count} onChange={e=>onChange({count:Number(e.target.value)})}/></label>
    <DatePicker label="ครบกำหนดงวดแรก" value={form.first} onChange={first=>onChange({first})}/>
    <SearchSelect label="วิธีคิดดอกเบี้ย" searchable={false} value={form.mode} options={Object.entries(modes).map(([value,label])=>({value,label}))} onChange={mode=>onChange({mode:mode as Installment['mode']})}/>
    {(form.mode==='flat'||form.mode==='reducing')&&<><label className="field">ดอกเบี้ย (%)<input inputMode="decimal" value={form.rate} onChange={e=>onChange({rate:e.target.value})}/></label><SearchSelect label="อัตราต่อ" searchable={false} value={form.ratePeriod} options={[{value:'year',label:'ปี'},{value:'month',label:'เดือน'}]} onChange={ratePeriod=>onChange({ratePeriod:ratePeriod as 'year'|'month'})}/></>}
    <AmountField required={false} label="ค่าธรรมเนียม (บาท)" value={form.fee} onChange={fee=>onChange({fee})}/>
    {form.mode==='fixed'&&<AmountField label="ยอดผ่อนตามธนาคาร (บาท)" value={form.installmentAmount} onChange={installmentAmount=>onChange({installmentAmount})}/>}
    {Number(form.fee)>0&&<SearchSelect label="การชำระค่าธรรมเนียม" searchable={false} value={form.feeSettlement} options={kind==='cashAdvance'?[{value:'financed',label:'รวมในยอดผ่อน'},{value:'withheld',label:'หักจากเงินที่ได้รับ'},{value:'paidNow',label:'จ่ายวันนี้'}]:[{value:'financed',label:'รวมในยอดผ่อน'},{value:'paidNow',label:'จ่ายวันนี้'}]} onChange={feeSettlement=>onChange({feeSettlement:feeSettlement as OriginFormState['feeSettlement']})}/>}
    {Number(form.fee)>0&&(form.mode==='fixed'||form.mode==='custom')&&form.feeSettlement==='financed'&&<label className="checkline full"><input type="checkbox" checked={form.feeIncludedInConfirmed} onChange={e=>onChange({feeIncludedInConfirmed:e.target.checked})}/>ยอดตามธนาคารรวมค่าธรรมเนียมแล้ว</label>}
    {(form.mode==='fixed'||form.mode==='custom')&&<p className="small muted full">ยอดที่ยืนยันแล้วจะไม่ถูกจัดเป็นดอกเบี้ยทั้งก้อน หากผู้ให้บริการไม่ได้แยกเงินต้น ดอกเบี้ย และค่าธรรมเนียม</p>}
    {kind==='installmentPurchase'&&workspace.trips.items.some(t=>!t.archived)&&<SearchSelect label="ทริป (ไม่บังคับ)" value={form.tripId} options={[{value:'',label:'ไม่ระบุทริป'},...workspace.trips.items.filter(t=>!t.archived).map(t=>({value:t.id,label:tripLabel(t)}))]} onChange={tripId=>onChange({tripId})}/>}
    {form.mode==='custom'&&<label className="field full">ตารางงวด<textarea required rows={4} value={form.custom} onChange={e=>onChange({custom:e.target.value})} placeholder="2027-01-25,2000,2000,0,0"/></label>}
    <label className="field full">หมายเหตุ<textarea rows={2} maxLength={1000} value={form.note} onChange={e=>onChange({note:e.target.value})}/></label>
    {(form.mode==='fixed'||form.mode==='custom')&&<label className="checkline full"><input type="checkbox" checked={!!form.estimated} onChange={e=>onChange({estimated:e.target.checked})}/>ตารางนี้เป็นประมาณการ รอตรวจยอดกับธนาคาร</label>}
    <div className="full preview-box">
      <button type="button" className="button compact" onClick={()=>{try{originTerms(form,kind);setIssue('')}catch(e){setIssue(dataError(e))}}}>คำนวณตารางผ่อน</button>
      {issue&&<p className="error-text">{issue}</p>}
      {preview&&<><dl className="summary-list">{[['เงินต้นที่ผ่อน',preview.principal],['เงินดาวน์',preview.down],['ยอดผ่อนต่องวด',preview.installment],['ดอกเบี้ยรวม',preview.interest],['ค่าธรรมเนียมที่ระบุ',preview.explicitFee],['ยอดผ่อนรวม',preview.repayment],['ส่วนต่างจากเงินต้น',preview.financingGap],['ต้นทุนรวม',preview.totalCost]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===null||value===undefined?'ไม่ทราบ':money(Number(value))}</dd></div>)}</dl>
      {kind==='installmentPurchase'&&<p className="small muted">{form.tripId?'ยอดเข้าทริป '+form.amount:'ไม่ระบุทริป'} · เงินออก ณ วันซื้อ {money((form.downPaid&&!form.prior?preview.down:0)+(form.feeSettlement==='paidNow'?preview.explicitFee:0))} · จ่ายก่อนเริ่มบันทึก {form.prior??0} งวด</p>}
      {kind==='cashAdvance'&&<p className="small muted">เงินที่ได้รับสุทธิ {form.feeSettlement==='withheld'?'หลังหักค่าธรรมเนียม':'เต็มยอดถอน'} · ค่าธรรมเนียม{form.feeSettlement==='withheld'?'ถูกหักจากเงินที่ได้รับ':form.feeSettlement==='paidNow'?'จ่ายวันนี้':'รวมในยอดผ่อน'}</p>}
      <p className="small muted">{!form.estimated&&preview.confidence==='confirmed'?'ตารางนี้เป็นยอดที่ยืนยันแล้ว':'ตารางนี้เป็นประมาณการ'} · งวดแรก {preview.first?dateLabel(preview.first):'—'} · งวดสุดท้าย {preview.last?dateLabel(preview.last):'—'}</p>
      <details><summary>ดูตารางงวด</summary><ScheduleTable rows={preview.rows}/></details></>}
    </div>
  </div>
}
