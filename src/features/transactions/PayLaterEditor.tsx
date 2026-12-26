import { useEffect, useMemo, useRef, useState } from 'react'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday, currentMonth, dateAt, monthLabel, shiftMonth } from '../../lib/dates'
import { minorInput, money } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import { paylaterBillsOf, paylaterDueDate } from '../planning/domain'
import type { PlanningData } from '../planning/domain'
import { buildOccurrences } from '../planning/domain'
import type { PayLaterRow } from '../planning/repository'
import { applyPaste, insertMissingMonths, parsePayLaterAmount } from './paylaterDraft'

type RowState={month:string;original:number|null;paid:number;remaining:number;amount:string;dueDate:string;unlockPaid:boolean}
type ProviderDraft={months:string[];drafts:Record<string,Partial<RowState>>;dirty:boolean}

export function PayLaterEditor({workspace,data,methodId,conversion,onClose,save}:{workspace:Workspace;data:PlanningData;methodId?:string;conversion?:{billingMonth:string;amountMinor:number;dueDate:string};onClose:()=>void;save:(methodId:string,rows:PayLaterRow[])=>Promise<void>}){
  const providers=workspace.methods.items.filter(m=>m.kind==='paylater'&&!m.archived)
  const [provider,setProvider]=useState(methodId&&providers.some(m=>m.id===methodId)?methodId:providers[0]?.id??'')
  const method=providers.find(m=>m.id===provider)
  const dueDay=method?.paylater?.dueDay??25
  const events=useMemo(()=>buildOccurrences(data,workspace),[data,workspace])
  const existing=paylaterBillsOf(data).filter(b=>b.methodId===provider).sort((a,b)=>a.billingMonth.localeCompare(b.billingMonth))
  const seedMonths=existing.length?existing.map(b=>b.billingMonth):[conversion?.billingMonth||currentMonth()]
  const [store,setStore]=useState<Record<string,ProviderDraft>>(()=>{
    const drafts:Record<string,Partial<RowState>>={}
    if(conversion?.billingMonth){
      const bill=existing.find(b=>b.billingMonth===conversion.billingMonth)
      drafts[conversion.billingMonth]={amount:minorInput((bill?.amountMinor??0)+conversion.amountMinor),dueDate:conversion.dueDate||bill?.dueDate}
    }
    return {[provider]:{months:conversion?.billingMonth&&!seedMonths.includes(conversion.billingMonth)?[...seedMonths,conversion.billingMonth].sort():seedMonths,drafts,dirty:!!conversion}}
  })
  const current=store[provider]??{months:seedMonths,drafts:{},dirty:false}
  const months=current.months
  const drafts=current.drafts
  const dirty=Object.values(store).some(item=>item.dirty)
  const dirtyRef=useRef(dirty)
  const savedRef=useRef(false)
  useEffect(()=>{dirtyRef.current=dirty},[dirty])
  const [warning,setWarning]=useState('')
  const [showPaid,setShowPaid]=useState(false)
  const [startMonth,setStartMonth]=useState(months[0]??currentMonth())
  const inputs=useRef(new Map<string,HTMLInputElement>())
  function update(patch:Partial<ProviderDraft>){
    setStore(old=>({...old,[provider]:{...(old[provider]??current),...patch}}))
  }
  const rows:RowState[]=months.map(month=>{
    const bill=existing.find(b=>b.billingMonth===month)
    const event=bill?events.get(bill.id):undefined
    const draft=drafts[month]??{}
    return {month,original:bill?.amountMinor??null,paid:event?.paid??0,remaining:event?.remaining??bill?.amountMinor??0,amount:draft.amount??(bill?minorInput(bill.amountMinor):''),dueDate:draft.dueDate??bill?.dueDate??paylaterDueDate(month,dueDay),unlockPaid:!!draft.unlockPaid}
  })
  const parsed=rows.map(r=>({...r,value:parsePayLaterAmount(r.amount)}))
  const changed=parsed.filter(r=>r.value!==null&&r.value!==undefined&&(r.original===null||r.value!==r.original||r.dueDate!==(existing.find(b=>b.billingMonth===r.month)?.dueDate??r.dueDate)))
  const originalTotal=rows.reduce((a,r)=>a+(r.original??0),0)
  const latestTotal=parsed.reduce((a,r)=>a+(typeof r.value==='number'?r.value:r.original??0),0)
  function patch(month:string,value:Partial<RowState>){
    update({drafts:{...drafts,[month]:{...drafts[month],...value}},dirty:true})
  }
  function addMonth(){
    const next=shiftMonth(months.at(-1)??startMonth,1)
    if(!months.includes(next))update({months:[...months,next].sort(),dirty:true})
  }
  function paste(from:number,text:string){
    const result=applyPaste(months,from,text)
    if(result.error){setWarning(result.error);return}
    const nextDrafts={...drafts}
    for(const [month,amount] of Object.entries(result.amounts)){
      const row=rows.find(r=>r.month===month)
      if(row&&row.paid>0&&row.remaining===0&&!row.unlockPaid){setWarning(monthLabel(month)+' ชำระครบแล้ว จึงไม่วางทับยอดนี้');return}
      nextDrafts[month]={...nextDrafts[month],amount}
    }
    setWarning('')
    update({months:result.months,drafts:nextDrafts,dirty:true})
  }
  async function submit(){
    if(!provider)throw Error('เพิ่มผู้ให้บริการ Pay Later ในตั้งค่าก่อน')
    if(parsed.some(r=>r.value===undefined))throw Error('มียอดที่ไม่ถูกต้อง')
    const payload:PayLaterRow[]=[]
    for(const row of parsed){
      if(row.value===null||row.value===undefined)continue
      if(row.value<row.paid)throw Error(monthLabel(row.month)+' มียอดชำระแล้ว จึงตั้งยอดบิลต่ำกว่านี้ไม่ได้')
      if(row.original!==null&&row.remaining===0&&row.paid>0&&row.value!==row.original&&!row.unlockPaid)throw Error(monthLabel(row.month)+' ชำระครบแล้ว หากต้องการแก้ยอดให้ยืนยันก่อน')
      if(row.original===row.value&&row.dueDate===(existing.find(b=>b.billingMonth===row.month)?.dueDate??row.dueDate))continue
      payload.push({billingMonth:row.month,amountMinor:row.value,dueDate:row.dueDate,unlockPaid:row.unlockPaid})
    }
    if(!payload.length)throw Error('ไม่มียอดที่เปลี่ยนแปลง')
    const others=providers.filter(p=>p.id!==provider&&store[p.id]?.dirty).map(p=>p.name)
    if(others.length&&!confirm('บันทึกเฉพาะ '+method?.name+' และทิ้งยอดที่ยังไม่บันทึกของ '+others.join(', ')+' หรือไม่?'))throw Error('เลือกผู้ให้บริการที่ต้องการบันทึกก่อนปิด')
    await save(provider,payload)
    savedRef.current=true
    update({dirty:false})
  }
  function close(){
    if(savedRef.current||!dirtyRef.current||confirm('มีการแก้ไขที่ยังไม่บันทึก ต้องการปิดหรือไม่?'))onClose()
  }
  const visible=rows.filter(row=>showPaid||!(row.paid>0&&row.remaining===0)||drafts[row.month])
  return <Editor title="ยอดบิลรายเดือน" description="กรอกยอดเต็มของบิลแต่ละเดือน ไม่ต้องบันทึกทีละสินค้า" onClose={close} onSave={submit} saveLabel="บันทึก" summary={<div className="monthly-total" role="status"><span>ยอดเดิม {money(originalTotal)} · ยอดล่าสุด {money(latestTotal)}</span><strong>ภาระ{latestTotal-originalTotal>=0?'เพิ่มขึ้น ':'ลดลง '}{money(Math.abs(latestTotal-originalTotal))}</strong></div>}>
    <div className="paylater-editor" onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement)e.preventDefault()}}>
      {!providers.length?<p className="notice">ยังไม่มีผู้ให้บริการ Pay Later กรุณาเพิ่มในตั้งค่า</p>:<>
        <SearchSelect disabled={!!conversion} label="ผู้ให้บริการ" value={provider} options={providers.map(m=>({value:m.id,label:m.name,search:m.provider}))} onChange={id=>{
          setProvider(id)
          setStartMonth(store[id]?.months[0]??paylaterBillsOf(data).filter(b=>b.methodId===id).map(b=>b.billingMonth).sort()[0]??currentMonth())
          setStore(old=>{
            if(old[id])return old
            const next=paylaterBillsOf(data).filter(b=>b.methodId===id).map(b=>b.billingMonth).sort()
            return {...old,[id]:{months:next.length?next:[currentMonth()],drafts:{},dirty:false}}
          })
        }}/>
        <div className="form-grid">
          <DatePicker label="เดือนเริ่มต้น" mode="month" value={startMonth} onChange={month=>{setStartMonth(month);if(!months.includes(month))update({months:[...months,month].sort(),dirty:true})}}/>
          <button type="button" className="button" onClick={()=>update({months:insertMissingMonths(months),dirty:true})}>เติมเดือนที่ขาด</button>
        </div>
        <p className="small muted">ยอดที่กรอกคือยอดบิลเต็ม ไม่ใช่ยอดคงเหลือ · ช่องว่างจะไม่ลบยอดเดิม</p>
        {warning&&<p className="error-text" role="alert">{warning}</p>}
        <label className="checkline"><input type="checkbox" checked={showPaid} onChange={e=>setShowPaid(e.target.checked)}/>แสดงเดือนที่ชำระครบแล้ว</label>
        <div className="paylater-head" aria-hidden="true"><span>เดือน</span><span>ยอดเดิม</span><span>ยอดล่าสุด</span></div>
        {visible.map((row,position)=>{
          const i=rows.findIndex(r=>r.month===row.month)
          const value=parsePayLaterAmount(row.amount)
          const state=!row.amount.trim()?(row.original===null?'blank':'omitted'):value===undefined?'invalid':row.original===null?'new':value!==row.original?'edited':'unchanged'
          const paidState=row.paid&&row.remaining===0?'paid':row.paid?'partial':''
          const overdue=row.dueDate<bangkokToday()&&row.remaining>0
          return <div className={'paylater-row '+state+(paidState?' '+paidState:'')} key={row.month}>
            <div><strong>{monthLabel(row.month)}</strong><p className="small muted">{state==='new'?'เดือนใหม่':state==='edited'?'แก้ไขแล้ว':state==='omitted'?'คงยอดเดิม':row.original===null?'ยังไม่มียอด':'ยอดเดิม'}{paidState==='paid'?' · ชำระครบ':paidState==='partial'?' · จ่ายบางส่วน':''}{overdue?' · เกินกำหนด':''}{row.amount.trim()==='0'||row.amount.trim()==='0.00'?' · ศูนย์โดยตั้งใจ':''}</p></div>
            <span>{row.original===null?'—':money(row.original)}</span>
            <label className="field">ยอดบิลเต็ม (บาท)<input ref={el=>{if(el)inputs.current.set(row.month,el);else inputs.current.delete(row.month)}} inputMode="decimal" value={row.amount} aria-label={'ยอดบิล '+monthLabel(row.month)} onChange={e=>patch(row.month,{amount:e.target.value})} onPaste={e=>{e.preventDefault();paste(i,e.clipboardData.getData('text'))}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();inputs.current.get(visible[position+1]?.month)?.focus()}}}/></label>
            <DatePicker label="ครบกำหนด" value={row.dueDate} min={row.month+'-01'} max={dateAt(shiftMonth(row.month,1),31)} onChange={dueDate=>patch(row.month,{dueDate})}/>
            {row.paid>0&&<p className="small muted full">จ่ายแล้ว {money(row.paid)} · คงเหลือ {money(Math.max(0,(typeof value==='number'?value:row.original??0)-row.paid))}</p>}
            {paidState==='paid'&&<label className="checkline full"><input type="checkbox" checked={row.unlockPaid} onChange={e=>patch(row.month,{unlockPaid:e.target.checked})}/>ยืนยันแก้เดือนที่ชำระครบแล้ว</label>}
          </div>
        })}
        <button type="button" className="button" onClick={addMonth}>เพิ่มเดือน</button>
        <p className="small muted">รวมยอดล่าสุด {money(latestTotal)} · เปลี่ยน {changed.length} เดือน</p>
      </>}
    </div>
  </Editor>
}
