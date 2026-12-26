import { useState } from 'react'
import { Editor } from '../../components/Editor'
import { SearchSelect } from '../../components/SearchSelect'
import { DatePicker } from '../../components/DatePicker'
import { money, minorInput, parseMinor } from '../../lib/money'
import { tripLabel, type Workspace } from '../settings/schema'
import type { Plan, PlanningData } from '../planning/domain'
import type { PlanningCommand } from '../planning/repository'
import type { Entry } from './domain'

type Props={workspace:Workspace;data:PlanningData;plan?:Plan;source?:Entry;save:(c:PlanningCommand)=>Promise<void>}
export function PurchaseLink({workspace,data,plan,source,save}:Props){
  const [open,setOpen]=useState(false)
  const [selected,setSelected]=useState('')
  const choices=data.plans.filter(p=>p.kind==='installment'&&p.terms.debtType!=='loan'&&!p.terms.originTransactionId&&p.status!=='cancelled'&&(!source?.cardId||p.methodId===source.cardId))
  const active=plan??choices.find(p=>p.id===selected)
  const linked=plan?.kind==='installment'?data.entries.find(e=>e.id===plan.terms.originTransactionId):undefined
  const original=linked??source
  const trip=workspace.trips.items.find(t=>t.id===linked?.tripId)
  if(!plan&&!choices.length)return null
  return <>
    {plan&&<p className="small muted">{linked?linked.title+' · '+(trip?tripLabel(trip):'ยังไม่ระบุทริป'):'ยังไม่มีรายการซื้อในรายงาน · หากเคยลงรายจ่ายไว้ ให้เปิดเมนูรายการเดิมเพื่อเชื่อม'}</p>}
    <button type="button" className="button compact" onClick={()=>setOpen(true)}>{linked?'แก้ไขรายการซื้อและทริป':source?'เชื่อมกับแผนผ่อนเดิม':'เพิ่มข้อมูลการซื้อ'}</button>
    {open&&<PurchaseForm key={active?.id??''} active={active} original={original} source={source} workspace={workspace} save={save} close={()=>setOpen(false)}>
      {!plan&&<SearchSelect label="แผนผ่อนที่มีอยู่" value={selected} onChange={setSelected} options={choices.map(p=>({value:p.id,label:p.name+' · '+(workspace.methods.items.find(m=>m.id===p.methodId)?.name??'ไม่ระบุบัตร')}))}/>}
    </PurchaseForm>}
  </>
}

function PurchaseForm({active,original,source,workspace,save,close,children}:Omit<Props,'data'|'plan'>&{active?:Plan;original?:Entry;close:()=>void;children:React.ReactNode}){
  const terms=active?.kind==='installment'?active.terms:null
  const price=terms?.originTransactionId?original?.amountMinor:terms?.principalMinor!=null?terms.principalMinor+terms.downMinor:null
  const [id]=useState(()=>original?.id??crypto.randomUUID())
  const [title,setTitle]=useState(original?.title??active?.name??'')
  const [note,setNote]=useState(original?.note??'')
  const [date,setDate]=useState(original?.date??'')
  const [trip,setTrip]=useState(original?.tripId??'')
  const [amount,setAmount]=useState(price?minorInput(price):'')
  return <Editor title="ข้อมูลการซื้อแบบผ่อน" onClose={close} onSave={async()=>{
    if(!active||!date)throw Error('เลือกแผนและวันที่ซื้อจริง')
    await save({kind:'attach',entryRevision:original?.revision,planId:active.id,revision:active.revision,source,purchaseId:id,title,date,tripId:trip||null,note,amountMinor:price??parseMinor(amount)})
  }}>
    <div className="form-grid entry-form">{children}
      {active&&<>
        <p className="notice full">{active.name} · ไม่สร้างงวดเพิ่มและไม่เปลี่ยนประวัติชำระ</p>
        <label className="field">ชื่อรายการ<input required value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <DatePicker label="วันที่ซื้อจริง" value={date} onChange={setDate}/>
        <label className="field">ราคาซื้อรวมเงินดาวน์ (บาท)<input required inputMode="decimal" readOnly={price!=null} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <SearchSelect label="ทริป" value={trip} onChange={setTrip} options={[{value:'',label:'ไม่ระบุทริป'},...workspace.trips.items.filter(t=>!t.archived||t.id===original?.tripId).map(t=>({value:t.id,label:tripLabel(t)}))]}/>
        <label className="field full">หมายเหตุ<input value={note} onChange={e=>setNote(e.target.value)}/></label>
        <p className="full small">{source?'แทนยอดเดิม '+money(source.amountMinor)+(source.cardId?' จากยอดซื้อเต็มจำนวน':' จากเงินสดออก'):'ใช้เฉพาะราคาซื้อในรายงาน'} · {trip?'รวมในทริปครั้งเดียว':'ไม่รวมในทริป'} · ไม่หักเงินสดเพิ่ม</p>
        {!original&&<label className="full"><input type="checkbox" required/> ตรวจแล้วว่าไม่มีรายการซื้อเดิมซ้ำในบัญชี</label>}
      </>}
    </div>
  </Editor>
}

export function SplitExpense({source,save}:{source:Entry;save:Props['save']}){
  const [open,setOpen]=useState(false)
  const [parts,setParts]=useState<{id:string;title:string;date:string;amount:string}[]>([])
  const part=(id:string)=>({id,title:source.title,date:source.date,amount:''})
  let total:number
  try{total=parts.reduce((sum,p)=>sum+parseMinor(p.amount||'0'),0)}catch{total=NaN}
  return <>
    <button type="button" className="button compact" onClick={()=>{setParts([part(source.id),part(crypto.randomUUID())]);setOpen(true)}}>แยกรายการ</button>
    {open&&<Editor title="แยกรายการ" onClose={()=>setOpen(false)} onSave={()=>save({kind:'split',source,parts:parts.map(({amount,...p})=>({...p,amountMinor:parseMinor(amount)}))})}>
      <p>คงหมวด ทริป และวิธีชำระเดิม · รวม {money(source.amountMinor)}</p>
      {parts.map((p,i)=>{
        const change=(patch:Partial<typeof p>)=>setParts(parts.map(v=>v.id===p.id?{...v,...patch}:v))
        return <div className="form-grid" key={p.id}>
          <label className="field">รายการ {i+1}<input required value={p.title} onChange={e=>change({title:e.target.value})}/></label>
          <DatePicker label="วันที่ซื้อ" value={p.date} onChange={date=>change({date})}/>
          <label className="field">จำนวนเงิน (บาท)<input required inputMode="decimal" value={p.amount} onChange={e=>change({amount:e.target.value})}/></label>
          {i>=2&&<button type="button" className="button" onClick={()=>setParts(parts.filter(v=>v.id!==p.id))}>เอาออก</button>}
        </div>
      })}
      <button type="button" className="button" disabled={parts.length>=20} onClick={()=>setParts([...parts,part(crypto.randomUUID())])}>เพิ่มส่วน</button>
      <p>ส่วนต่าง {Number.isFinite(total)?money(source.amountMinor-total):'ตรวจยอดเงิน'}</p>
    </Editor>}
  </>
}
