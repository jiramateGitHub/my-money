import { useRef,useState } from 'react'
import { useDiscardMessage } from '../../components/useDiscardMessage'
import { AmountField } from '../../components/AmountField'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday,dateAt,dateLabel,shiftMonth } from '../../lib/dates'
import { money,minorInput,parseMinor } from '../../lib/money'
import { dataError } from '../../lib/errors'
import { sumMinor } from '../transactions/domain'
import type { Workspace } from '../settings/schema'
import { auditNew,makeSchedule } from './domain'
import type { Installment, Plan, ScheduleRow } from './domain'
const modes={zero:'ผ่อน 0%',fixed:'ยอดผ่อนคงที่',flat:'ดอกเบี้ย Flat rate',reducing:'ลดต้นลดดอก',custom:'ตารางชำระเอง'}
export function ScheduleTable({rows}:{rows:ScheduleRow[]}){
 return <><p className="schedule-hint small muted">เลื่อนตารางไปทางขวาเพื่อดูเงินต้น ดอกเบี้ย และค่าธรรมเนียม</p><div className="schedule-scroll" tabIndex={0} role="region" aria-label="ตารางงวด"><table><thead><tr><th>งวด</th><th>ครบกำหนด</th><th>ยอดจ่าย</th><th>เงินต้น</th><th>ดอกเบี้ย</th><th>ค่าธรรมเนียม</th></tr></thead><tbody>{rows.map(r=><tr key={r.ordinal}><td>{r.ordinal}</td><td>{dateLabel(r.dueDate)}</td>{[r.amountMinor,r.principalMinor,r.interestMinor,r.feeMinor].map((v,i)=><td key={i}>{v===null?'—':money(v)}</td>)}</tr>)}</tbody></table></div></>
}
export function PlanEditor({workspace,original,locked:readOnly=false,initialKind='recurring',simulate,onSimulation,save,onClose}:{workspace:Workspace;original?:Plan;locked?:boolean;initialKind?:Plan['kind'];simulate?:boolean;onSimulation?:(plan:Plan)=>void;save:(plan:Plan)=>Promise<void>;onClose:()=>void}){
 const id=useRef(original?.id??crypto.randomUUID())
 const [kind,setKind]=useState<Plan['kind']>(original?.kind??(simulate?'installment':initialKind))
 const t=original?.kind==='installment'?original.terms:undefined
 const locked=readOnly||!!t?.originTransactionId
 const [name,setName]=useState(original?.name??'')
 const [categoryId,setCategory]=useState(original?.categoryId??'')
 const [child,setChild]=useState(original?.subcategoryId??'')
 const [method,setMethod]=useState(original?.methodId??'')
 const [provider,setProvider]=useState(original?.provider??'')
 const [note,setNote]=useState(original?.note??'')
 const [first,setFirst]=useState(original?.kind==='recurring'?original.terms.startDate:original?.kind==='once'?original.terms.dueDate:t?.rows[0].dueDate??bangkokToday())
 const [end,setEnd]=useState(original?.kind==='recurring'?original.terms.endDate??'':'')
 const [interval,setInterval]=useState(original?.kind==='recurring'?original.terms.intervalMonths:1)
 const [estimated,setEstimated]=useState(original?.kind==='recurring'||original?.kind==='once'?original.terms.estimated:false)
 const [mode,setMode]=useState<Installment['mode']>(t?.mode??'zero')
 const [amount,setAmount]=useState(original?.kind==='recurring'||original?.kind==='once'?minorInput(original.terms.amountMinor):t?minorInput(t.mode==='fixed'?t.rows[0].amountMinor:t.principalMinor===null?null:t.principalMinor+t.downMinor):'')
 const [principal,setPrincipal]=useState(minorInput(t?.principalMinor??null))
 const [down,setDown]=useState(minorInput(t?.downMinor??0))
 const [count,setCount]=useState(t?.rows.length??6)
 const [prior,setPrior]=useState(t?.priorPaidCount??0)
 const [rate,setRate]=useState(t?.rateScaled==null?'0':String(t.rateScaled/10000))
 const [ratePeriod,setRatePeriod]=useState<'year'|'month'>(t?.ratePeriod??'year')
 const [fee,setFee]=useState(minorInput(t?.explicitFeeMinor??0))
 const [debtType,setDebtType]=useState(t?.debtType??'installment')
 const [custom,setCustom]=useState(t?.rows.map(r=>[r.dueDate,minorInput(r.amountMinor),minorInput(r.principalMinor),minorInput(r.interestMinor),minorInput(r.feeMinor)].join(',')).join('\n')??'')
 const [preview,setPreview]=useState<Installment|null>(null)
 const [issue,setIssue]=useState('')
 const categories=workspace.categories.items.filter(c=>c.type==='expense'&&(!c.archived||c.id===original?.categoryId))
 const cat=categories.find(c=>c.id===categoryId)
 function terms(){
  const r=Number(rate)
  if(!/^\d{1,3}(?:\.\d{1,4})?$/.test(rate)||r>100)throw Error('ดอกเบี้ยต้องอยู่ระหว่าง 0–100%')
  const rows=mode==='custom'?custom.trim().split(/\r?\n/).filter(Boolean).map((line,i)=>{
   const [dueDate,a,p,interest,f]=line.split(',').map(v=>v.trim())
   return {ordinal:i+1,dueDate,amountMinor:parseMinor(a??''),principalMinor:p?parseMinor(p):null,interestMinor:interest?parseMinor(interest):null,feeMinor:f?parseMinor(f):null}
  }):undefined
  const schedule=makeSchedule({mode,amount:mode==='custom'?0:parseMinor(amount),principal:principal.trim()?parseMinor(principal):null,down:parseMinor(down),count,first,rateScaled:Math.round(r*10000),ratePeriod,fee:parseMinor(fee),prior:simulate?0:prior,custom:rows,debtType})
  return schedule
 }
 async function submit(){
  const base={...auditNew(),id:id.current,name:name.trim()|| (simulate?'แผนจากการลองผ่อน':''),categoryId:categoryId|| (simulate?categories[0]?.id??'':''),subcategoryId:child||null,methodId:method||null,provider,note,status:original?.status??'active' as const,inactiveFrom:original?.inactiveFrom??null,revision:original?.revision??1}
  if(!base.name||!base.categoryId)throw Error('ระบุชื่อและหมวดหมู่')
  let plan:Plan
  if(locked&&original)plan={...original,name:base.name,provider,note}
  else if(kind==='installment')plan={...base,kind,terms:terms()}
  else if(kind==='recurring')plan={...base,kind,terms:{startDate:first,endDate:end||null,intervalMonths:interval,amountMinor:parseMinor(amount),estimated}}
  else plan={...base,kind,terms:{dueDate:first,amountMinor:parseMinor(amount),estimated}}
  if(simulate){if(plan.kind!=='installment'||plan.terms.rows[0].dueDate<bangkokToday()||plan.terms.rows.at(-1)!.dueDate.slice(0,7)>shiftMonth(bangkokToday().slice(0,7),96))throw Error('จำลองตั้งแต่วันนี้และภายใน 97 เดือน');onSimulation?.(plan)}
  else await save(plan)
 }
 const dates=kind==='recurring'&&Number.isInteger(interval)&&interval>=1&&interval<=36
  ?[0,1,2].map(i=>shiftMonth(first.slice(0,7),i*interval)).filter(m=>m.length===7)
    .map(m=>dateAt(m,Number(first.slice(-2)))).filter(d=>!end||d<=end):[]
 return <Editor validateFields discardMessage={useDiscardMessage(kind,name,categoryId,child,method,provider,note,first,end,interval,estimated,mode,amount,principal,down,count,prior,rate,ratePeriod,fee,debtType,custom)} title={simulate?'ลองผ่อนเพิ่ม':original?'แก้ไขแผนจ่าย':'เพิ่มแผนจ่าย'} description={locked?'แผนเชื่อมรายการจริงหรือมีประวัติแล้ว แก้ได้เฉพาะชื่อ ผู้ให้บริการและหมายเหตุ':'กำหนดภาระตามจริง โดยไม่สร้างรายการชำระทันที'} onClose={onClose} onSave={submit} saveLabel={simulate?'คำนวณ':'บันทึกแผน'}>
 <div className="form-grid">
 <label className="field full">ชื่อรายการ{!simulate&&' *'}<input data-initial-focus required={!simulate} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
 {!simulate&&<div className="full"><SearchSelect label="ประเภทแผน" searchable={false} disabled={Boolean(original)} value={kind}
  onChange={value=>{setKind(value as Plan['kind']);setPreview(null)}}
  options={[{value:'recurring',label:'รายจ่ายประจำ'},{value:'once',label:'จ่ายครั้งเดียว'},{value:'installment',label:'ผ่อน / สินเชื่อ'}]}/></div>}
 {!locked&&<>
 <div className="full"><SearchSelect label="หมวดหมู่" required value={categoryId} options={categories.map(c=>({value:c.id,label:c.icon+' '+c.name}))} onChange={v=>{setCategory(v);setChild('')}}/></div>
 <SearchSelect label="หมวดย่อย" value={child} options={[{value:'',label:'ไม่ระบุ'},...(cat?.children.filter(c=>!c.archived||c.id===original?.subcategoryId).map(c=>({value:c.id,label:c.name}))??[])]} onChange={setChild}/>
 <SearchSelect label="วิธีชำระ" value={method} options={[{value:'',label:'ไม่ระบุ'},...workspace.methods.items.filter(m=>!m.archived||m.id===original?.methodId).map(m=>({value:m.id,label:m.name}))]} onChange={setMethod}/>
 {kind==='installment'&&<>
  <SearchSelect label="รูปแบบผ่อน" searchable={false} value={mode} onChange={value=>{setMode(value as Installment['mode']);setPreview(null)}}
   options={Object.entries(modes).map(([value,label])=>({value,label}))}/>
  <SearchSelect label="ประเภทหนี้" searchable={false} value={debtType} onChange={setDebtType}
   options={[{value:'installment',label:'ผ่อนสินค้า'},{value:'loan',label:'สินเชื่อ'},{value:'paylater',label:'PayLater'},{value:'other',label:'อื่น ๆ'}]}/>
 </>}
 {(kind!=='installment'||mode!=='custom')&&<><AmountField label={kind==='installment'?mode==='fixed'?'ยอดต่องวด (บาท)':'เงินต้นก่อนดาวน์ (บาท)':'ยอดชำระ (บาท)'} value={amount} onChange={v=>{setAmount(v);setPreview(null)}}/><DatePicker label="วันครบกำหนดแรก" value={first} onChange={v=>{setFirst(v);setPreview(null)}}/></>}
 {kind==='recurring'&&<><label className="field">จ่ายทุก (เดือน)<input required type="number" min={1} max={36} value={interval} onChange={e=>setInterval(Number(e.target.value))}/></label><DatePicker label="สิ้นสุด (ไม่บังคับ)" value={end} onChange={setEnd} clearable/>{dates.length>0?<p className="full small muted">กำหนดจ่ายจากวันเริ่มต้น<br/>{dates.map((d,i)=><span key={d} className="plan-date">{i>0?' · ':''}{dateLabel(d)}</span>)}</p>:end&&end<first?<p className="full error-text">วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่มต้น</p>:null}</>}
 {kind!=='installment'&&<label className="checkline full"><input type="checkbox" checked={estimated} onChange={e=>setEstimated(e.target.checked)}/>ยอดประมาณการ (ปรับยอดจริงเมื่อชำระ)</label>}
 {kind==='installment'&&<>
 {mode!=='custom'&&<label className="field">จำนวนงวด<input type="number" required min={1} max={60} value={count} onChange={e=>{setCount(Number(e.target.value));setPreview(null)}}/></label>}
 <label className="field">เงินดาวน์ (บาท)<input required inputMode="decimal" value={down} onChange={e=>{setDown(e.target.value);setPreview(null)}}/></label>
 {(mode==='fixed'||mode==='custom')&&<label className="field">เงินต้นหลังดาวน์ (ไม่บังคับ)<input inputMode="decimal" value={principal} onChange={e=>setPrincipal(e.target.value)}/></label>}
 {!simulate&&<label className="field">งวดที่จ่ายก่อนเริ่มใช้<input type="number" min={0} max={60} required value={prior} onChange={e=>setPrior(Number(e.target.value))}/></label>}
 {(mode==='flat'||mode==='reducing')&&<>
  <label className="field">ดอกเบี้ย (%)<input inputMode="decimal" required value={rate} onChange={e=>setRate(e.target.value)}/></label>
  <SearchSelect label="อัตราต่อ" searchable={false} value={ratePeriod} onChange={value=>setRatePeriod(value as 'year'|'month')}
   options={[{value:'year',label:'ปี'},{value:'month',label:'เดือน'}]}/>
  <label className="field">ค่าธรรมเนียมรวม (บาท)<input inputMode="decimal" required value={fee} onChange={e=>setFee(e.target.value)}/></label>
 </>}
 {mode==='custom'&&<label className="field full">ตารางงวด (หนึ่งบรรทัดต่อหนึ่งงวด)<textarea required rows={5} value={custom} onChange={e=>setCustom(e.target.value)} placeholder="2027-01-25,1000,900,100,0"/><span className="small muted">วันที่, ยอดงวด, เงินต้น, ดอกเบี้ย, ค่าธรรมเนียม (บาท; ส่วนที่ไม่ทราบเว้นว่าง)</span></label>}
 <div className="full"><button className="button" type="button" onClick={()=>{try{setPreview(terms());setIssue('')}catch(e){setIssue(dataError(e));setPreview(null)}}}>ดูตารางชำระ</button>{issue&&<p className="error-text">{issue}</p>}{preview&&<><p className="small muted">ยอดผ่อนรวม {money(sumMinor(preview.rows.map(r=>r.amountMinor)))} · ไม่รวมดาวน์ {money(preview.downMinor)}</p><ScheduleTable rows={preview.rows}/></>}</div>
 </>}
 </>}
 <details className="full subsection"><summary>ผู้ให้บริการและรายละเอียด</summary><div className="form-grid"><label className="field full">ผู้ให้บริการ<input maxLength={100} value={provider} onChange={e=>setProvider(e.target.value)}/></label><label className="field full">หมายเหตุ<textarea maxLength={1000} rows={2} value={note} onChange={e=>setNote(e.target.value)}/></label></div></details>
 </div></Editor>
}
