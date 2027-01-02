import { useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { bangkokToday, dateAt, monthLabel, shiftMonth } from '../../lib/dates'
import { minorInput, money, parseMinor } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import { makeFields, sumMinor } from './domain'
import type { EntryDraft, EntryFields } from './domain'
import { EntryTitleField, type TitleHistory } from './EntryTitleField'

type Override={amount?:string;date?:string;skip?:boolean;pending?:boolean}
export type MonthlyDraft={start:string;end:string;day:string;base:string;role:string;title:string;category:string;method:string;changes:Record<string,Override>}
type Props={titleHistory:TitleHistory;resume?:MonthlyDraft;discardMessage?:string;workspace:Workspace;draft:EntryDraft;initialAmount:string;onSingle:(values?:MonthlyDraft)=>void;onClose:()=>void;onDismiss?:()=>void;save:(rows:EntryFields[])=>Promise<void>}

function amountValue(value:string){
  try{return parseMinor(value)||null}catch{return null}
}

export function MonthlyIncomeEditor({titleHistory,workspace,draft,initialAmount,resume,discardMessage,onSingle,onClose,onDismiss,save}:Props){
  const {finance}=workspace
  const today=bangkokToday(),month=draft.date.slice(0,7)
  const [start,setStart]=useState(resume?.start??(month.slice(0,4)+'-01'))
  const [end,setEnd]=useState(resume?.end??month)
  const [day,setDay]=useState(resume?.day??String(finance.salaryMinor?finance.salaryDay:30))
  const [base,setBase]=useState(resume?.base??(initialAmount||((!draft.categoryId||draft.categoryId===finance.salaryCategoryId)&&finance.salaryMinor?minorInput(finance.salaryMinor):'')))
  const [role,setRole]=useState(resume?.role??(draft.categoryId&&draft.categoryId!==finance.salaryCategoryId?'other':'salary'))
  const [title,setTitle]=useState(resume?.title??(draft.title||(role==='salary'?'เงินเดือน':'')))
  const [category,setCategory]=useState(resume?.category??(draft.categoryId||finance.salaryCategoryId))
  const [method,setMethod]=useState(resume?.method??(draft.paymentMethodId??''))
  const [changes,setChanges]=useState<Record<string,Override>>(resume?.changes??{})
  const values={start,end,day,base,role,title,category,method,changes}
  const [initial]=useState(()=>JSON.stringify(values))
  const changed=!!resume||initial!==JSON.stringify(values)
  const [warning,setWarning]=useState('')
  const inputs=useRef(new Map<string,HTMLInputElement>())
  const months=Array.from({length:12},(_,i)=>shiftMonth(start,i)).filter(m=>m.length===7&&m<=end)
  const rangeError=end<start?'เดือนสิ้นสุดต้องไม่ก่อนเดือนเริ่มต้น':months.at(-1)!==end?'เลือกได้ครั้งละไม่เกิน 12 เดือน':''
  const rows=months.map(m=>{
    const change=changes[m]??{}
    const date=change.date??dateAt(m,Number(day))
    const amount=change.amount??base
    return {month:m,date,amount,value:amountValue(amount),skip:!!change.skip,pending:date>today||(change.pending??false)}
  })
  const selected=rangeError?[]:rows.filter(r=>!r.skip)
  const total=selected.reduce((sum,r)=>sum+(r.value??0),0)
  const valid=selected.length>0&&selected.every(r=>r.value)&&Number.isSafeInteger(total)
  const incomplete=selected.filter(row=>!row.value)
  const firstInvalid=incomplete[0]
  const invalidAmount=incomplete.some(row=>row.amount.trim())
  function jumpToAmount(){
    const input=inputs.current.get(firstInvalid.month)
    input?.focus()
    input?.scrollIntoView({block:'center'})
  }
  function patch(m:string,values:Override){
    setChanges(old=>({...old,[m]:{...old[m],...values}}))
  }
  function paste(from:number,text:string){
    const values=text.trim().split(/\r?\n|\t/).map(v=>v.trim().replace(/^([0-9]{1,3}(?:,[0-9]{3})+)(\.\d{1,2})?$/,s=>s.replaceAll(',','')))
    const targets=rows.slice(from).filter(r=>!r.skip)
    if(values.length>targets.length||values.some(v=>!amountValue(v))){
      setWarning('วางยอดบวกหนึ่งค่าต่อเดือน ไม่เกิน '+targets.length+' ค่า · ยังไม่ได้เปลี่ยนยอด')
      return
    }
    setWarning('')
    values.forEach((amount,i)=>patch(targets[i].month,{amount}))
  }
  async function submit(){
    if(warning)throw Error(warning)
    if(rangeError)throw Error(rangeError)
    if(!selected.length)throw Error('เลือกอย่างน้อยหนึ่งเดือน')
    sumMinor(selected.map(r=>r.value??0))
    const fields=selected.map(row=>{
      if(!row.value)throw Error('ตรวจยอด '+monthLabel(row.month)+' ต้องมากกว่าศูนย์และมีทศนิยมไม่เกินสองตำแหน่ง')
      if(!row.date.startsWith(row.month))throw Error('เลือกวันที่ภายใน '+monthLabel(row.month))
      const entry=makeFields({...draft,type:'income',treatment:'ordinary',title,categoryId:category,subcategoryId:category===draft.categoryId?draft.subcategoryId:null,paymentMethodId:method||null,date:row.date,amountMinor:row.value,status:row.pending?'pending':'settled'},workspace)
      if(role==='salary'||role==='extra'){
        entry.replacesIncome=role
        entry.planningRelevant=true
      }
      return entry
    })
    await save(fields)
  }
  return <Editor title="เพิ่มรายรับหลายเดือน" validateFields onClose={onClose} onDismiss={onDismiss} onSave={submit}
    discardMessage={discardMessage||(changed?'ทิ้งรายรับหลายเดือนที่ยังไม่ได้บันทึกหรือไม่?':undefined)}
    summary={<div className="monthly-head monthly-total" role="status">
      {valid?<><span>รับแล้ว {selected.filter(r=>!r.pending).length} · รอรับ {selected.filter(r=>r.pending).length}</span><strong>{money(total)}</strong></>:
        firstInvalid?<><span>ยอดครบ {selected.length-incomplete.length} จาก {selected.length} เดือน</span><button type="button" className="button compact" onClick={jumpToAmount}>ตรวจ {monthLabel(firstInvalid.month)}</button></>:
        <span>{rangeError||(!selected.length?'เลือกอย่างน้อยหนึ่งเดือน':'ยอดรวมเกินขอบเขต')}</span>}
    </div>} saveDisabled={!valid||!!warning} saveLabel={valid?'บันทึก '+selected.length+' รายการ':'บันทึก'}>
    <div className="monthly-income" onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&!e.target.closest('.anchored-popup'))e.preventDefault()}}>
      <div className="period-presets"><button type="button" className="button" aria-pressed="false" onClick={()=>onSingle(changed?values:undefined)}>ครั้งเดียว</button><button type="button" className="button" aria-pressed="true">หลายเดือน</button></div>
      <div className="monthly-grid">
        <EntryTitleField {...titleHistory} type="income" required initialFocus value={title} onChange={setTitle}/>
        <SearchSelect label="หมวดหมู่" required value={category} options={workspace.categories.items.filter(c=>c.type==='income'&&!c.archived).map(c=>({value:c.id,label:c.icon+' '+c.name}))} onChange={id=>{setCategory(id);setRole(id===finance.salaryCategoryId?'salary':'other')}}/>
        <SearchSelect label="การนับในประมาณการ" searchable={false} value={role} onChange={setRole} options={[{value:'salary',label:'แทนเงินเดือน'},{value:'extra',label:'แทนรายได้ประจำอื่น'},{value:'other',label:'รายรับเพิ่มเติม'}]}/>
        <SearchSelect label="วิธีรับเงิน" value={method} onChange={setMethod} options={[{value:'',label:'ไม่ระบุ'},...workspace.methods.items.filter(m=>!m.archived&&m.kind!=='credit').map(m=>({value:m.id,label:m.name}))]}/>
      </div>
      <p className="notice">{role==='other'?'บวกเพิ่มจากรายได้ตามแผน หากเป็นเงินเดือนให้เลือก “แทนเงินเดือน”':'ใช้ยอดที่กรอกแทน'+(role==='salary'?'เงินเดือน':'รายได้ประจำอื่น')+'ตามแผนเฉพาะเดือนที่เลือก ทั้งยอดรับแล้วและรอรับ'}</p>
      <div className="monthly-grid">
        <DatePicker mode="month" label="เริ่มเดือน" value={start} onChange={setStart}/>
        <DatePicker mode="month" label="ถึงเดือน" value={end} onChange={setEnd}/>
        <SearchSelect label="วันที่รับเงิน" value={day} onChange={setDay} options={Array.from({length:31},(_,i)=>({value:String(i+1),label:i===30?'สิ้นเดือน':'วันที่ '+(i+1)}))}/>
        <label className="field">ยอดตั้งต้น (บาท)<input inputMode="decimal" placeholder="0.00" value={base} onChange={e=>setBase(e.target.value)}/></label>
      </div>
      {rangeError?<p className="error-text" role="alert">{rangeError}</p>:<>
        {draft.note&&<p className="small muted">หมายเหตุทุกเดือน · {draft.note}</p>}
        <div className="monthly-head"><h3>ตรวจยอดรายเดือน</h3><button type="button" className="button compact" disabled={!amountValue(base)} onClick={()=>{selected.forEach(r=>patch(r.month,{amount:base}));setWarning('')}}>ใช้ยอดตั้งต้นทุกเดือน</button></div>
        <p className="small muted">ถ้าเดือนไหนมีวันไม่ถึง จะใช้วันสิ้นเดือน · วางยอดจาก Excel หรือกด Enter เพื่อกรอกเดือนถัดไป</p>
        {warning&&<p role="alert" className="error-text">{warning} <button type="button" className="button compact" onClick={()=>setWarning('')}>ใช้ยอดเดิม</button></p>}
        {firstInvalid&&<span id="monthly-error" className={invalidAmount?"amount-error":"sr-only"}>กรอกยอดมากกว่าศูนย์ ทศนิยมไม่เกินสองตำแหน่ง</span>}
        <div className="monthly-list">{rows.map((r,i)=>{
          const label=monthLabel(r.month)
          const previous=rows.slice(0,i).reverse().find(v=>!v.skip)
          return <div className="monthly-row" key={r.month}>
            <label className="checkline"><input type="checkbox" checked={!r.skip} onChange={()=>patch(r.month,{skip:!r.skip})}/>{label}</label>
            {!r.skip&&<>
              <DatePicker label="วันที่รับ" value={r.date} min={r.month+'-01'} max={dateAt(r.month,31)} onChange={date=>patch(r.month,{date,pending:date>today})}/>
              <div className="monthly-amount"><label className="field">ยอด (บาท)<input aria-label={'ยอด '+label} ref={el=>{if(el)inputs.current.set(r.month,el);else inputs.current.delete(r.month)}} inputMode="decimal" placeholder="0.00" value={r.amount} aria-invalid={!!r.amount&&!r.value} aria-describedby={!r.value?"monthly-error":undefined} onFocus={e=>e.target.select()} onChange={e=>{setWarning('');patch(r.month,{amount:e.target.value})}}
                onPaste={e=>{e.preventDefault();paste(i,e.clipboardData.getData('text'))}}
                onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();const next=rows.slice(i+1).find(v=>!v.skip);if(next)inputs.current.get(next.month)?.focus();else e.currentTarget.blur()}}}/></label>
                <button type="button" className="icon-button" title="คัดลอกยอดเดือนก่อน" aria-label={'คัดลอกยอดเดือนก่อนมา '+label} disabled={!previous?.value} onClick={()=>patch(r.month,{amount:previous?.amount})}><Copy size={17}/></button></div>
              <button type="button" className={'button compact '+(r.pending?'pending-tag':'settled-tag')} aria-label={label+' '+(r.pending?'รอรับ':'รับแล้ว')} disabled={r.date>today} onClick={()=>patch(r.month,{pending:!r.pending})}>{r.pending?'รอรับ':'รับแล้ว'}</button>
            </>}
          </div>
        })}</div>

      </>}
    </div>
  </Editor>
}
