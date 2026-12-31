import { useDiscardMessage } from '../../components/useDiscardMessage'
import { AmountField } from '../../components/AmountField'
import { cardCycle, sumMinor } from '../transactions/domain'
import { LoadingState } from '../../components/QueryState'
import { lazy,Suspense,useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { useMutation } from '@tanstack/react-query'
import { Archive, CalendarDays, ChevronDown, CreditCard, FolderOpen, MapPin, Pencil, Plus, RefreshCw, Settings, UserRound, Wallet, X } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { bangkokToday, currentMonth, monthLabel, dateAt, dateLabel } from '../../lib/dates'
import { minorInput, money, parseMinor } from '../../lib/money'
import { saveWorkspace } from './repository'
import { methodKinds, methodLabels, validateChange,tripLabel } from './schema'
import type { Category, Change, Finance, PaymentMethod, Workspace,Trip } from './schema'
import { workspaceKey } from './useWorkspace'

const DataPanel=lazy(()=>import('../data/DataPanel'))

type Save = (change: Change) => Promise<void>
const ordered = <T extends {sortOrder:number;name:string}>(items:T[]) => [...items].sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'th'))
const nextOrder = (items:{sortOrder:number}[]) => Math.max(-1,...items.map(item=>item.sortOrder))+1
const replace = <T extends {id:string}>(items:T[],item:T) => items.some(old=>old.id===item.id)?items.map(old=>old.id===item.id?item:old):[...items,item]
const icons:Record<string,string>={'📦':'ทั่วไป','💰':'เงิน','💼':'งาน','🍽️':'อาหาร','☕':'เครื่องดื่ม','🚆':'เดินทาง','🏠':'บ้าน','🩺':'สุขภาพ','🛍️':'ซื้อของ','🔄':'ประจำ','🎬':'บันเทิง','💳':'บัตร','💡':'ไฟฟ้า','🎓':'การศึกษา','✈️':'ท่องเที่ยว','🎁':'ของขวัญ','🐾':'สัตว์เลี้ยง','📱':'โทรศัพท์'}
const emptyCategory = (type:Category['type'],items:Category[]):Category => ({id:crypto.randomUUID(),name:'',type,icon:'📦',color:'#6366f1',sortOrder:nextOrder(items.filter(c=>c.type===type)),archived:false,children:[]})
const emptyMethod = (items:PaymentMethod[]):PaymentMethod => ({id:crypto.randomUUID(),name:'',kind:'bank',provider:'',color:'#6366f1',sortOrder:nextOrder(items),archived:false})

function CategoryEditor({value,isNew,data,save,onClose}:{value:Category;isNew:boolean;data:Workspace;save:Save;onClose:()=>void}){
  const [draft,setDraft]=useState(value)
  const patch=(value:Partial<Category>)=>setDraft(old=>({...old,...value}))
  const finance=data.finance
  const archiveReason=draft.purpose?'หมวดหลักไม่สามารถเก็บถาวรได้'
    :Object.hasOwn(finance.categoryBudgets,draft.id)?'นำงบหมวดนี้ออกใน “แก้ไขประมาณการ” ก่อนเก็บถาวร'
    :finance.salaryCategoryId===draft.id||finance.extraCategoryId===draft.id||finance.additions.some(a=>a.categoryId===draft.id)
      ?'เปลี่ยนหมวดรายรับใน “แก้ไขประมาณการ” ก่อนเก็บถาวร':''
  return <Editor discardMessage={useDiscardMessage(draft)} title={isNew?'เพิ่มหมวดหมู่':'แก้ไขหมวดหมู่'} description="เก็บถาวรแทนการลบ เพื่อรักษาประวัติเดิม" onClose={onClose} onSave={()=>save({key:'categories',value:{...data.categories,items:replace(data.categories.items,draft)}})}>
    <div className="form-grid">
      <label className="field full">ชื่อหมวดหมู่ *<input data-initial-focus required maxLength={100} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
      <SearchSelect label="ประเภท" searchable={false} value={draft.type} disabled={!isNew} onChange={type=>patch({type:type as Category['type']})}
        options={[{value:'income',label:'รายรับ'},{value:'expense',label:'รายจ่าย'}]}/>
      <label className="field">ลำดับ *<input type="number" min={0} max={9999} required value={draft.sortOrder} onChange={e=>patch({sortOrder:Number(e.target.value)})}/><span className="small muted">เลขน้อยแสดงก่อน</span></label>
      <SearchSelect label="ไอคอน" searchable={false} value={draft.icon} onChange={icon=>patch({icon})}
        options={[...new Set([draft.icon,...Object.keys(icons)])].map(icon=>({value:icon,label:icon+' '+(icons[icon]??'ไอคอนเดิม')}))}/>
      <label className="field">สี<input className="color-input" type="color" value={draft.color} onChange={e=>patch({color:e.target.value})}/></label>
      <label className="checkline full"><input type="checkbox" checked={draft.archived} disabled={!!archiveReason} onChange={e=>patch({archived:e.target.checked})}/>เก็บถาวร</label>
      {archiveReason&&<p className="full small muted">{archiveReason}</p>}
    </div>
    <div className="subsection"><div className="panel-head"><h3>หมวดหมู่ย่อย</h3><button type="button" className="button compact" disabled={draft.children.length>=100} onClick={()=>patch({children:[...draft.children,{id:crypto.randomUUID(),name:'',sortOrder:nextOrder(draft.children),archived:false}]})}><Plus size={16}/>เพิ่ม</button></div>
      {draft.children.length===0&&<p className="muted small">ยังไม่มีหมวดหมู่ย่อย</p>}
      {draft.children.map((child,index)=><div className="child-editor" key={child.id}><label className="field">ชื่อหมวดย่อย {index+1} *<input required maxLength={100} value={child.name} onChange={e=>patch({children:replace(draft.children,{...child,name:e.target.value})})}/></label><label className="field order-field">ลำดับ *<input type="number" min={0} max={9999} required value={child.sortOrder} onChange={e=>patch({children:replace(draft.children,{...child,sortOrder:Number(e.target.value)})})}/></label>{value.children.some(c=>c.id===child.id)?<label className="checkline"><input type="checkbox" checked={child.archived} onChange={e=>patch({children:replace(draft.children,{...child,archived:e.target.checked})})}/>เก็บถาวร</label>:
        <button type="button" className="button compact danger" aria-label={'นำหมวดย่อยออก '+(child.name||index+1)} onClick={()=>patch({children:draft.children.filter(c=>c.id!==child.id)})}>นำออก</button>}</div>)}
    </div>
  </Editor>
}

function MethodEditor({value,isNew,data,save,onClose}:{value:PaymentMethod;isNew:boolean;data:Workspace;save:Save;onClose:()=>void}){
  const [draft,setDraft]=useState(value)
  const [limit,setLimit]=useState(minorInput(value.card?.limitMinor??null))
  const patch=(value:Partial<PaymentMethod>)=>setDraft(old=>({...old,...value}))
  async function saveMethod(){
    const item={...draft}
    if(item.kind==='credit'&&item.card)item.card={...item.card,limitMinor:limit.trim()?parseMinor(limit):null}
    else delete item.card
    if(item.kind==='paylater')item.paylater={dueDay:item.paylater?.dueDay??25}
    else delete item.paylater
    await save({key:'methods',value:{...data.methods,items:replace(data.methods.items,item)}})
  }
  const card=draft.kind==='credit'?draft.card:undefined
  const cycle=card&&[card.cutDay,card.payDay].every(d=>Number.isInteger(d)&&d>=1&&d<=31)?cardCycle(bangkokToday(),card):null
  return <Editor validateFields discardMessage={useDiscardMessage(draft,limit)} title={isNew?'เพิ่มวิธีชำระ':'แก้ไขวิธีชำระ'} description="ใช้ระบุช่องทางจ่ายและรอบใบแจ้งยอดบัตร" onClose={onClose} onSave={saveMethod}>
    <div className="form-grid">
      <label className="field full">ชื่อวิธีชำระ *<input data-initial-focus required maxLength={100} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
      <SearchSelect label="ประเภท" searchable={false} value={draft.kind} disabled={!isNew}
        onChange={value=>{const kind=value as PaymentMethod['kind'];patch({kind,card:draft.card??(kind==='credit'?{limitMinor:null,cutDay:1,payDay:25}:undefined),paylater:draft.paylater??(kind==='paylater'?{dueDay:25}:undefined)})}}
        options={methodKinds.map(kind=>({value:kind,label:methodLabels[kind]}))}/>
      <label className="field">ผู้ให้บริการ<input maxLength={100} value={draft.provider} onChange={e=>patch({provider:e.target.value})}/></label>
      <label className="field">ลำดับ *<input type="number" min={0} max={9999} value={draft.sortOrder} required onChange={e=>patch({sortOrder:Number(e.target.value)})}/><span className="small muted">เลขน้อยแสดงก่อน</span></label>
      <label className="field">สี<input className="color-input" type="color" value={draft.color} onChange={e=>patch({color:e.target.value})}/></label>
      {card&&<><div className="full"><AmountField label="วงเงิน (บาท ไม่บังคับ)" required={false} value={limit} onChange={setLimit}/></div>
        <label className="field">วันตัดรอบ *<input required type="number" min={1} max={31} value={card.cutDay} onChange={e=>patch({card:{...card,cutDay:Number(e.target.value)}})}/></label>
        <label className="field">วันครบกำหนด *<input required type="number" min={1} max={31} value={card.payDay} onChange={e=>patch({card:{...card,payDay:Number(e.target.value)}})}/></label>
        {cycle&&<div className="full cycle-preview" role="status">
          <strong>ถ้าใช้บัตรวันนี้</strong>
          <span>ตัดรอบ {dateLabel(dateAt(cycle.billingMonth,card.cutDay))}</span>
          <span>ครบกำหนด {dateLabel(cycle.cardDue)}</span>
        </div>}
        <p className="small muted full">ถ้าวันจ่ายไม่เกินวันตัดรอบ จะจ่ายเดือนถัดไป วันที่เกินสิ้นเดือนใช้วันสุดท้ายของเดือน</p></>}
      {draft.kind==='paylater'&&<label className="field">วันครบกำหนดเริ่มต้น *<input required type="number" min={1} max={31} value={draft.paylater?.dueDay??25} onChange={e=>patch({paylater:{dueDay:Number(e.target.value)}})}/></label>}
      <label className="checkline full"><input type="checkbox" checked={draft.archived} onChange={e=>patch({archived:e.target.checked})}/>เก็บถาวร</label>
    </div>
  </Editor>
}

function FinanceEditor({data,save,onClose,initialField}:{initialField?:string;data:Workspace;save:Save;onClose:()=>void}){
  const base=data.finance
  const [draft,setDraft]=useState({...base,effectiveMonth:base.effectiveMonth<currentMonth()?currentMonth():base.effectiveMonth})
  const [amounts,setAmounts]=useState({salary:minorInput(base.salaryMinor),extra:minorInput(base.extraMinor),living:minorInput(base.livingMinor),other:minorInput(base.otherMinor),target:minorInput(base.targetMinor),opening:minorInput(base.openingCashMinor)})
  const [budgets,setBudgets]=useState(Object.entries(base.categoryBudgets).map(([id,amount])=>({id,amount:minorInput(amount)})))
  const [additions,setAdditions]=useState(base.additions.map(item=>({...item,amount:minorInput(item.amountMinor)})))
  const income=ordered(data.categories.items.filter(c=>c.type==='income'&&!c.archived))
  const expenses=ordered(data.categories.items.filter(c=>c.type==='expense'&&!c.archived))
  const patch=(value:Partial<Finance>)=>setDraft(old=>({...old,...value}))
  async function saveFinance(){
    if(new Set(budgets.map(b=>b.id)).size!==budgets.length)throw new Error('ไม่สามารถกำหนดงบหมวดเดียวกันซ้ำ')
    const value:Finance={...draft,salaryMinor:parseMinor(amounts.salary),extraMinor:parseMinor(amounts.extra),livingMinor:parseMinor(amounts.living),otherMinor:parseMinor(amounts.other),targetMinor:parseMinor(amounts.target),openingCashMinor:amounts.opening.trim()?parseMinor(amounts.opening):null,categoryBudgets:Object.fromEntries(budgets.map(b=>[b.id,parseMinor(b.amount)])),additions:additions.map(({amount,...item})=>({...item,amountMinor:parseMinor(amount)}))}
    await save({key:'finance',value})
  }
  const moneyField=(key:keyof typeof amounts,label:string,optional=false)=>
    <AmountField label={label} initialFocus={key===(initialField??'salary')} required={!optional} allowZero value={amounts[key]} onChange={v=>setAmounts(old=>({...old,[key]:v}))}/>
  let balance:number|null=null
  let allocated:number|null=null
  try{
    allocated=sumMinor(budgets.map(b=>parseMinor(b.amount)))
    balance=parseMinor(amounts.living)-allocated
  }catch{/* Incomplete amounts are validated by AmountField. */}
  const over=balance!==null&&balance<0
  return <Editor validateFields discardMessage={useDiscardMessage(draft,amounts,budgets,additions)} title="รายได้และงบประมาณ" description="ใช้คาดการณ์ตั้งแต่เดือนที่เลือก โดยไม่แก้รายการเงินจริง" onClose={onClose} onSave={saveFinance}>
    <div className="form-grid">
      <div className="full"><DatePicker label="เดือนที่เริ่มใช้" mode="month" min={base.effectiveMonth>currentMonth()?base.effectiveMonth:currentMonth()} value={draft.effectiveMonth} onChange={effectiveMonth=>patch({effectiveMonth})}/></div>
      <h3 className="full">รายรับประจำ</h3>
      {moneyField('salary','เงินเดือน (บาท)')}<label className="field">วันที่รับเงินเดือน *<input required type="number" min={1} max={31} value={draft.salaryDay} onChange={e=>patch({salaryDay:Number(e.target.value)})}/></label>
      <div className="full"><SearchSelect label="หมวดเงินเดือน" value={draft.salaryCategoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={salaryCategoryId=>patch({salaryCategoryId})}/></div>
      {moneyField('extra','รายได้ประจำอื่น (บาท)')}<label className="field">วันที่รับรายได้อื่น *<input required type="number" min={1} max={31} value={draft.extraDay} onChange={e=>patch({extraDay:Number(e.target.value)})}/></label>
      <div className="full"><SearchSelect label="หมวดรายได้ประจำอื่น" value={draft.extraCategoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={extraCategoryId=>patch({extraCategoryId})}/></div>
      <h3 className="full">ค่าใช้จ่ายและเป้าหมาย</h3>
      {moneyField('living','งบใช้จ่ายทั่วไป (บาท)')}{moneyField('other','รายจ่ายอื่นตามแผน (บาท)')}<div className="full">{moneyField('target','เป้าหมายเงินเหลือขั้นต่ำ (บาท)')}</div>
    </div>
    {budgets.length>0&&<div role="status" className="budget-feedback">
      <div>จัดสรรแล้ว<strong>{allocated===null?'—':money(allocated)}</strong></div>
      <div className={over?'expense-text':''} tabIndex={-1} data-field-error={over||undefined}>
        {over?'เกินงบใช้จ่ายทั่วไป':'ยังจัดสรรได้'}<strong>{balance===null?'—':money(Math.abs(balance))}</strong>
      </div>
    </div>}
    <details className="subsection"><summary>งบประมาณแยกตามหมวด ({budgets.length})</summary>
      {!budgets.length&&<p className="small muted">แบ่งงบใช้จ่ายทั่วไปให้แต่ละหมวดได้ตามต้องการ</p>}
      {budgets.map((budget,i)=><div className="budget-row" key={i}>
        <SearchSelect label={'หมวด '+(i+1)} value={budget.id} options={expenses.map(c=>({value:c.id,label:c.name,disabled:budgets.some((b,j)=>j!==i&&b.id===c.id)}))} onChange={id=>setBudgets(old=>old.map((b,j)=>i===j?{...b,id}:b))}/>
        <AmountField label="บาท" allowZero value={budget.amount} onChange={amount=>setBudgets(old=>old.map((b,j)=>i===j?{...b,amount}:b))}/>
        <button type="button" className="icon-button danger" aria-label={'นำงบหมวดออก '+expenses.find(c=>c.id===budget.id)?.name} onClick={()=>setBudgets(old=>old.filter((_,j)=>i!==j))}><X size={19}/></button>
      </div>)}
      <button type="button" className="button compact" disabled={budgets.length>=expenses.length} onClick={()=>{const next=expenses.find(c=>!budgets.some(b=>b.id===c.id));if(next)setBudgets(old=>[...old,{id:next.id,amount:'0.00'}])}}><Plus size={16}/>เพิ่มงบหมวด</button>
    </details>
    <details className="subsection"><summary>รายได้ครั้งเดียว ({additions.length})</summary>
      {additions.map((item,i)=><div className="addition-row form-grid" key={item.id}>
        <h3 className="full">รายได้ครั้งเดียว {i+1}</h3>
        <label className="field full">ชื่อรายได้ *<input maxLength={100} required value={item.name} onChange={e=>setAdditions(old=>replace(old,{...item,name:e.target.value}))}/></label>
        <DatePicker label="วันที่" value={item.date} onChange={date=>setAdditions(old=>replace(old,{...item,date}))}/>
        <AmountField label="บาท" value={item.amount} onChange={amount=>setAdditions(old=>replace(old,{...item,amount}))}/>
        <SearchSelect label="หมวด" value={item.categoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={categoryId=>setAdditions(old=>replace(old,{...item,categoryId}))}/>
        <button type="button" className="button danger" aria-label={'นำรายได้ออก '+(item.name||i+1)} onClick={()=>setAdditions(old=>old.filter(a=>a.id!==item.id))}>นำออก</button>
      </div>)}
      <button type="button" className="button compact" disabled={additions.length>=100} onClick={()=>setAdditions(old=>[...old,{id:crypto.randomUUID(),date:bangkokToday(),name:'',amountMinor:0,amount:'',categoryId:draft.extraCategoryId}])}><Plus size={16}/>เพิ่มรายได้</button>
    </details>
    <details className="subsection" open={initialField==='opening'}><summary>เงินสดตั้งต้น (ไม่บังคับ)</summary><p className="small muted">กรอกยอดก่อนรายการแรกของเดือนตั้งต้น เพื่อคำนวณเงินสดคงเหลือจากรายการจริง</p><div className="form-grid">{moneyField('opening','เงินสดต้นเดือน (บาท)',true)}<DatePicker label="เดือนตั้งต้น" mode="month" value={draft.openingMonth} onChange={openingMonth=>patch({openingMonth})}/></div></details>
  </Editor>
}

function PreferencesEditor({data,save,onClose}:{data:Workspace;save:Save;onClose:()=>void}){
  const [draft,setDraft]=useState(data.preferences)
  return <Editor discardMessage={useDiscardMessage(draft)} title="การแสดงผล" description="ช่วงคาดการณ์เริ่มต้นเมื่อเปิดหน้าแผนการเงิน" onClose={onClose} onSave={()=>save({key:'preferences',value:draft})}>
    <SearchSelect label="ช่วงคาดการณ์" searchable={false} value={String(draft.forecastMonths)}
      onChange={months=>setDraft(old=>({...old,forecastMonths:months==='6'?6:12}))}
      options={[{value:'6',label:'6 เดือน'},{value:'12',label:'12 เดือน'}]}/>
    <p className="muted small">ภาษาไทย ใช้เงินบาทและเวลาประเทศไทย</p>
  </Editor>
}
function TripEditor({value,data,save,onClose}:{value:Trip;data:Workspace;save:Save;onClose:()=>void}){
 const [draft,setDraft]=useState(value)
 return <Editor discardMessage={useDiscardMessage(draft)} title="จัดการทริป" description="วันที่อ้างอิงใช้แยกทริปชื่อซ้ำ ไม่จำกัดวันที่รายจ่าย" onClose={onClose} onSave={()=>save({key:'trips',value:{...data.trips,items:replace(data.trips.items,draft)}})}>
 <label className="field">ชื่อทริป *<input data-initial-focus required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
 <DatePicker label="วันที่อ้างอิง (ไม่บังคับ)" value={draft.startDate??''} onChange={value=>setDraft({...draft,startDate:value||null})} clearable/>
 <label className="checkline"><input type="checkbox" checked={draft.archived} onChange={e=>setDraft({...draft,archived:e.target.checked})}/>เก็บถาวร</label>
 </Editor>
}
type Edit={kind:'trip';value:Trip}|{kind:'category';value:Category;isNew:boolean}|{kind:'method';value:PaymentMethod;isNew:boolean}|{kind:'finance'|'preferences'}
export function SettingsPage({uid,accountEmail,data,refreshedAt,refresh,refreshing}:{uid:string;accountEmail:string;data:Workspace;refreshedAt:number;refresh:()=>void;refreshing:boolean}){
  const [params,setParams]=useSearchParams()
  const target=params.get('edit')
  const initialField=target==='opening'?'opening':target==='budget'?'living':undefined
  const [edit,setEdit]=useState<Edit|null>(null)
  const [showArchived,setShowArchived]=useState(false)
  const [notice,setNotice]=useState('')
  const mutation=useMutation({mutationFn:(change:Change)=>{validateChange(data,change);return saveWorkspace(uid,change,data)},onSuccess:(next,change)=>{queryClient.setQueryData(workspaceKey(uid),next);if(change.key==='finance')void queryClient.invalidateQueries({queryKey:['uid',uid,'planningInputs'],exact:true,refetchType:'none'});setNotice('บันทึกการตั้งค่าแล้ว')}})
  const save:Save=async change=>{await mutation.mutateAsync(change)}
  const activeCategories=data.categories.items.filter(c=>!c.archived)
  const activeMethods=data.methods.items.filter(m=>!m.archived)
  const [search,setSearch]=useState('')
  const trips=data.trips.items.filter(t=>showArchived||!t.archived)
  const results=trips.filter(t=>tripLabel(t).toLocaleLowerCase('th').includes(search.trim().toLocaleLowerCase('th')))
  const jump=(id:string)=>{
    const target=document.getElementById(id)
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:'start'})
  }
  const close=()=>{
    setEdit(null)
    if(initialField){
      const next=new URLSearchParams(params)
      next.delete('edit')
      setParams(next,{replace:true})
    }
  }
  return <>
    <header className="page-heading section-banner settings-heading"><div><h1 id="settings-top" tabIndex={-1}>ตั้งค่า</h1></div><button type="button" className="button" disabled={refreshing||mutation.isPending||!!edit} onClick={refresh}><RefreshCw size={17} className={refreshing?'animate-spin':''}/>โหลดใหม่</button></header>
    <div className="settings-tools"><label className="checkline"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>แสดงข้อมูลที่เก็บถาวร</label><Link className="button" to="/reports">เปิดรายงาน</Link></div>
    {notice&&<p role="status" className="success-text status-message">{notice}</p>}
    <nav className="settings-jumps" aria-label="ไปยังส่วนตั้งค่า">
      {[['basics','หมวดหมู่'],['methods','วิธีชำระ'],['trips','ทริป'],['budget','งบประมาณ'],['preferences','การแสดงผล'],['data-tools','จัดการข้อมูล']].map(([id,label])=>
        <button type="button" key={id} onClick={()=>jump(id)}>{label}</button>)}
    </nav>
    <div className="settings-layout">
      <div className="settings-stack">
        <h2 tabIndex={-1} id="basics" className="settings-group-label">ข้อมูลพื้นฐาน</h2>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><FolderOpen size={20}/></span><div><h2>หมวดหมู่</h2><p className="small muted">{activeCategories.length} หมวดที่ใช้งาน</p></div></div></div>
          {(['income','expense'] as const).map(type=><details className="master-group" key={type}><summary><span>{type==='income'?'รายรับ':'รายจ่าย'}</span><span className="small muted">{activeCategories.filter(c=>c.type===type).length} หมวด{showArchived&&' + เก็บถาวร '+data.categories.items.filter(c=>c.type===type&&c.archived).length}</span><ChevronDown size={17}/></summary>
            <div className="master-list">{ordered(data.categories.items.filter(c=>c.type===type&&(showArchived||!c.archived))).map(category=><div className="master-row" key={category.id}><span className="category-icon" style={{background:category.color+'1a',color:category.color}}>{category.icon}</span><div className="master-name"><strong>{category.name}</strong><p className="small muted">{ordered(category.children.filter(c=>showArchived||!c.archived)).map(c=>c.name+(c.archived?' (เก็บถาวร)':'')).join(' · ')||'ไม่มีหมวดย่อย'}</p>{category.archived&&<span className="tag"><Archive size={13}/>เก็บถาวร</span>}</div><button className="icon-button" type="button" aria-label={'แก้ไข '+category.name} onClick={()=>setEdit({kind:'category',value:category,isNew:false})} disabled={refreshing}><Pencil size={17}/></button></div>)}</div>
            <button className="button compact" type="button" disabled={refreshing} onClick={()=>setEdit({kind:'category',value:emptyCategory(type,data.categories.items),isNew:true})}><Plus size={17}/>เพิ่มหมวด{type==='income'?'รายรับ':'รายจ่าย'}</button>
          </details>)}
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><CreditCard size={20}/></span><div><h2 tabIndex={-1} id="methods">วิธีชำระและบัตร</h2><p className="small muted">{activeMethods.length} วิธีที่ใช้งาน</p></div></div><button type="button" className="button compact" aria-label="เพิ่มวิธีชำระ" disabled={refreshing} onClick={()=>setEdit({kind:'method',value:emptyMethod(data.methods.items),isNew:true})}><Plus size={17}/>เพิ่ม</button></div>
          <div className="master-list">{ordered(data.methods.items.filter(m=>showArchived||!m.archived)).map(method=><div className="master-row" key={method.id}><span className="category-icon" style={{background:method.color+'1a',color:method.color}}>{method.kind==='credit'?<CreditCard size={19}/>:<Wallet size={19}/>}</span><div className="master-name"><strong>{method.name}</strong><p className="small muted">{methodLabels[method.kind]}{method.provider?' · '+method.provider:''}
            {method.card&&<><br/>ตัดรอบวันที่ {method.card.cutDay} จ่ายวันที่ {method.card.payDay}</>}
            {method.paylater&&<><br/>ครบกำหนดวันที่ {method.paylater.dueDay}</>}</p>{method.archived&&<span className="tag">เก็บถาวร</span>}</div><button className="icon-button" type="button" aria-label={'แก้ไข '+method.name} onClick={()=>setEdit({kind:'method',value:method,isNew:false})} disabled={refreshing}><Pencil size={17}/></button></div>)}</div>
          {activeMethods.length===0&&<p className="small muted">ยังไม่มีวิธีชำระที่ใช้งาน</p>}
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><MapPin size={20}/></span><div><h2 tabIndex={-1} id="trips">ทริป</h2><p className="small muted">{data.trips.items.filter(t=>!t.archived).length} ทริปที่ใช้งาน</p></div></div><button type="button" className="button compact" aria-label="เพิ่มทริป" disabled={refreshing} onClick={()=>setEdit({kind:'trip',value:{id:crypto.randomUUID(),name:'',startDate:null,archived:false}})}><Plus size={17}/>เพิ่ม</button></div><p className="small muted">เลือกทริปได้เมื่อบันทึกรายจ่าย ไม่บังคับ</p><details className="master-group trip-master-list"><summary><span>รายการทริป</span><span className="small muted">{trips.length} ทริป</span><ChevronDown size={17}/></summary>{(trips.length>=10||search)&&<label className="field">ค้นหาทริป<input type="search" value={search} placeholder="ชื่อหรือวันที่อ้างอิง" onChange={e=>setSearch(e.target.value)}/></label>}
          <div className="master-list">{results.map(t=><div className="master-row" key={t.id}><div className="master-name"><strong>{tripLabel(t)}</strong></div><button type="button" className="icon-button" disabled={refreshing} aria-label={'แก้ไข '+tripLabel(t)} onClick={()=>setEdit({kind:'trip',value:t})}><Pencil size={17}/></button></div>)}</div>{!results.length&&<p role="status" className="small muted">{search?"ไม่พบทริปที่ค้นหา":"ไม่มีทริปที่แสดง"}</p>}</details></section>
      </div>
      <div className="settings-stack">
        <h2 tabIndex={-1} id="budget" className="settings-group-label">การเงินและข้อมูลบัญชี</h2>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><Wallet size={20}/></span><div><h2>รายได้และงบประมาณ</h2><p className="small muted">เริ่มใช้ {monthLabel(data.finance.effectiveMonth)}</p></div></div></div>
          <dl className="summary-list">{[['เงินเดือน',data.finance.salaryMinor],['รายได้ประจำอื่น',data.finance.extraMinor],['งบใช้จ่ายทั่วไป',data.finance.livingMinor],['รายจ่ายอื่นตามแผน',data.finance.otherMinor],['เป้าหมายเงินเหลือ',data.finance.targetMinor]].map(([label,amount])=><div key={label}><dt>{label}</dt><dd>{money(Number(amount))}</dd></div>)}</dl>
          <p className="small muted">งบหมวด {Object.keys(data.finance.categoryBudgets).length} หมวด · รายได้ครั้งเดียว {data.finance.additions.length} รายการ</p>
          <button className="button wide" type="button" disabled={refreshing} onClick={()=>setEdit({kind:'finance'})}>แก้ไขประมาณการ</button>
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><Settings size={20}/></span><div><h2 tabIndex={-1} id="preferences">การแสดงผล</h2><p className="small muted">ภาษาไทย · บาท (THB)</p></div></div><button className="icon-button" aria-label="แก้ไขการแสดงผล" onClick={()=>setEdit({kind:'preferences'})} disabled={refreshing}><Pencil size={17}/></button></div><div className="setting-line"><span><CalendarDays size={18}/>ช่วงคาดการณ์</span><strong>{data.preferences.forecastMonths} เดือน</strong></div></section>
        <section className="panel"><div className="section-heading"><span className="metric-icon"><UserRound size={18}/></span><div><h2>ข้อมูลส่วนตัว</h2>{accountEmail&&<p className="workspace-email">{accountEmail}</p>}<p className="small muted">บัญชีเจ้าของ</p></div></div><p className="small muted">อัปเดตล่าสุด {new Date(refreshedAt).toLocaleString('th-TH-u-ca-gregory',{timeZone:'Asia/Bangkok'})}</p></section><Suspense fallback={<LoadingState title="กำลังโหลดเครื่องมือจัดการข้อมูล…"/>}><DataPanel uid={uid} workspace={data}/></Suspense>
      </div>
    </div>
    <button type="button" className="button compact settings-return" onClick={()=>jump('settings-top')}>กลับไปด้านบน</button>
    {edit?.kind==='trip'&&<TripEditor value={edit.value} data={data} save={save} onClose={close}/>}
    {edit?.kind==='category'&&<CategoryEditor value={edit.value} isNew={edit.isNew} data={data} save={save} onClose={close}/>}
    {edit?.kind==='method'&&<MethodEditor value={edit.value} isNew={edit.isNew} data={data} save={save} onClose={close}/>}
    {(edit?.kind==='finance'||(initialField&&!refreshing))&&<FinanceEditor key={initialField} initialField={initialField} data={data} save={save} onClose={close}/>}
    {edit?.kind==='preferences'&&<PreferencesEditor data={data} save={save} onClose={close}/>}
  </>
}
