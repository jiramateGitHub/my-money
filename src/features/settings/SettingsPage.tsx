import { LoadingState } from '../../components/QueryState'
import { lazy,Suspense,useState } from 'react'
import { Link } from 'react-router-dom'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { useMutation } from '@tanstack/react-query'
import { Archive, CalendarDays, ChevronDown, CreditCard, FolderOpen, MapPin, Pencil, Plus, RefreshCw, Settings, Wallet, X } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { bangkokToday, currentMonth, monthLabel } from '../../lib/dates'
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
const icons = ['📦','💰','💼','🍽️','☕','🚆','🏠','🩺','🛍️','🔄','🎬','💳','💡','🎓','✈️','🎁','🐾','📱']
const emptyCategory = (type:Category['type'],items:Category[]):Category => ({id:crypto.randomUUID(),name:'',type,icon:'📦',color:'#6366f1',sortOrder:nextOrder(items.filter(c=>c.type===type)),archived:false,children:[]})
const emptyMethod = (items:PaymentMethod[]):PaymentMethod => ({id:crypto.randomUUID(),name:'',kind:'bank',provider:'',color:'#6366f1',sortOrder:nextOrder(items),archived:false})

function CategoryEditor({value,isNew,data,save,onClose}:{value:Category;isNew:boolean;data:Workspace;save:Save;onClose:()=>void}){
  const [draft,setDraft]=useState(value)
  const patch=(value:Partial<Category>)=>setDraft(old=>({...old,...value}))
  return <Editor title={isNew?'เพิ่มหมวดหมู่':'แก้ไขหมวดหมู่'} description="เก็บถาวรแทนการลบ เพื่อรักษาประวัติเดิม" onClose={onClose} onSave={()=>save({key:'categories',value:{...data.categories,items:replace(data.categories.items,draft)}})}>
    <div className="form-grid">
      <label className="field full">ชื่อหมวดหมู่<input required maxLength={100} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
      <SearchSelect label="ประเภท" searchable={false} value={draft.type} disabled={!isNew} onChange={type=>patch({type:type as Category['type']})}
        options={[{value:'income',label:'รายรับ'},{value:'expense',label:'รายจ่าย'}]}/>
      <label className="field">ลำดับ<input type="number" min={0} max={9999} required value={draft.sortOrder} onChange={e=>patch({sortOrder:Number(e.target.value)})}/></label>
      <SearchSelect label="ไอคอน" searchable={false} value={draft.icon} onChange={icon=>patch({icon})}
        options={[...new Set([draft.icon,...icons])].map(icon=>({value:icon,label:icon}))}/>
      <label className="field">สี<input className="color-input" type="color" value={draft.color} onChange={e=>patch({color:e.target.value})}/></label>
      <label className="checkline full"><input type="checkbox" checked={draft.archived} disabled={Boolean(draft.purpose)} onChange={e=>patch({archived:e.target.checked})}/>เก็บถาวร {draft.purpose?'(หมวดหลักไม่สามารถเก็บถาวรได้)':''}</label>
    </div>
    <div className="subsection"><div className="panel-head"><h3>หมวดหมู่ย่อย</h3><button type="button" className="button compact" onClick={()=>patch({children:[...draft.children,{id:crypto.randomUUID(),name:'',sortOrder:nextOrder(draft.children),archived:false}]})}><Plus size={16}/>เพิ่ม</button></div>
      {draft.children.length===0&&<p className="muted small">ยังไม่มีหมวดหมู่ย่อย</p>}
      {draft.children.map(child=><div className="child-editor" key={child.id}><label className="field">ชื่อ<input required maxLength={100} value={child.name} onChange={e=>patch({children:replace(draft.children,{...child,name:e.target.value})})}/></label><label className="field order-field">ลำดับ<input type="number" min={0} max={9999} required value={child.sortOrder} onChange={e=>patch({children:replace(draft.children,{...child,sortOrder:Number(e.target.value)})})}/></label><label className="checkline"><input type="checkbox" checked={child.archived} onChange={e=>patch({children:replace(draft.children,{...child,archived:e.target.checked})})}/>เก็บถาวร</label></div>)}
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
  return <Editor title={isNew?'เพิ่มวิธีชำระ':'แก้ไขวิธีชำระ'} description="ใช้ระบุช่องทางจ่ายและรอบใบแจ้งยอดบัตร" onClose={onClose} onSave={saveMethod}>
    <div className="form-grid">
      <label className="field full">ชื่อวิธีชำระ<input required maxLength={100} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
      <SearchSelect label="ประเภท" searchable={false} value={draft.kind} disabled={!isNew}
        onChange={value=>{const kind=value as PaymentMethod['kind'];patch({kind,card:kind==='credit'?{limitMinor:null,cutDay:1,payDay:25}:undefined,paylater:kind==='paylater'?{dueDay:25}:undefined})}}
        options={methodKinds.map(kind=>({value:kind,label:methodLabels[kind]}))}/>
      <label className="field">ผู้ให้บริการ<input maxLength={100} value={draft.provider} onChange={e=>patch({provider:e.target.value})}/></label>
      <label className="field">ลำดับ<input type="number" min={0} max={9999} value={draft.sortOrder} required onChange={e=>patch({sortOrder:Number(e.target.value)})}/></label>
      <label className="field">สี<input className="color-input" type="color" value={draft.color} onChange={e=>patch({color:e.target.value})}/></label>
      {draft.card&&<><label className="field full">วงเงิน (บาท · ไม่บังคับ)<input inputMode="decimal" value={limit} onChange={e=>setLimit(e.target.value)} placeholder="ไม่ระบุ"/></label>
        <label className="field">วันตัดรอบ<input required type="number" min={1} max={31} value={draft.card.cutDay} onChange={e=>patch({card:{...draft.card!,cutDay:Number(e.target.value)}})}/></label>
        <label className="field">วันครบกำหนด<input required type="number" min={1} max={31} value={draft.card.payDay} onChange={e=>patch({card:{...draft.card!,payDay:Number(e.target.value)}})}/></label>
        <p className="small muted full">ถ้าวันจ่ายอยู่ก่อนหรือเท่ากับวันตัดรอบ จะครบกำหนดในเดือนถัดไป วันที่เกินสิ้นเดือนจะใช้วันสุดท้ายของเดือน</p></>}
      {draft.kind==='paylater'&&<label className="field">วันครบกำหนดเริ่มต้น<input required type="number" min={1} max={31} value={draft.paylater?.dueDay??25} onChange={e=>patch({paylater:{dueDay:Number(e.target.value)}})}/></label>}
      <label className="checkline full"><input type="checkbox" checked={draft.archived} onChange={e=>patch({archived:e.target.checked})}/>เก็บถาวร</label>
    </div>
  </Editor>
}

function FinanceEditor({data,save,onClose}:{data:Workspace;save:Save;onClose:()=>void}){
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
  const moneyField=(key:keyof typeof amounts,label:string,optional=false)=><label className="field">{label}<input inputMode="decimal" required={!optional} value={amounts[key]} onChange={e=>setAmounts(old=>({...old,[key]:e.target.value}))} placeholder="0.00"/></label>
  return <Editor title="รายได้และงบประมาณ" description="กำหนดรายได้และงบที่ใช้คาดการณ์ ยอดนี้แยกจากรายการจริง" onClose={onClose} onSave={saveFinance}>
    <div className="form-grid">
      <div className="full"><DatePicker label="เดือนที่เริ่มใช้" mode="month" min={base.effectiveMonth>currentMonth()?base.effectiveMonth:currentMonth()} value={draft.effectiveMonth} onChange={effectiveMonth=>patch({effectiveMonth})}/></div>
      {moneyField('salary','เงินเดือน (บาท)')}<label className="field">วันที่รับเงินเดือน<input required type="number" min={1} max={31} value={draft.salaryDay} onChange={e=>patch({salaryDay:Number(e.target.value)})}/></label>
      <div className="full"><SearchSelect label="หมวดเงินเดือน" value={draft.salaryCategoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={salaryCategoryId=>patch({salaryCategoryId})}/></div>
      {moneyField('extra','รายได้ประจำอื่น (บาท)')}<label className="field">วันที่รับรายได้อื่น<input required type="number" min={1} max={31} value={draft.extraDay} onChange={e=>patch({extraDay:Number(e.target.value)})}/></label>
      <div className="full"><SearchSelect label="หมวดรายได้ประจำอื่น" value={draft.extraCategoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={extraCategoryId=>patch({extraCategoryId})}/></div>
      {moneyField('living','งบใช้จ่ายทั่วไป (บาท)')}{moneyField('other','รายจ่ายอื่นตามแผน (บาท)')}{moneyField('target','เป้าหมายเงินเหลือขั้นต่ำ (บาท)')}
    </div>
    <details className="subsection"><summary>งบประมาณแยกตามหมวด ({budgets.length})</summary><p className="small muted">ยอดรวมงบหมวดต้องไม่เกินงบใช้จ่ายทั่วไป</p>
      {budgets.map((budget,i)=><div className="budget-row" key={i}>
        <SearchSelect label="หมวด" value={budget.id} options={expenses.map(c=>({value:c.id,label:c.name}))} onChange={id=>setBudgets(old=>old.map((b,j)=>i===j?{...b,id}:b))}/>
        <label className="field">บาท<input inputMode="decimal" required value={budget.amount} onChange={e=>setBudgets(old=>old.map((b,j)=>i===j?{...b,amount:e.target.value}:b))}/></label>
        <button type="button" className="icon-button danger" aria-label="นำงบหมวดออก" onClick={()=>setBudgets(old=>old.filter((_,j)=>i!==j))}><X size={19}/></button>
      </div>)}
      <button type="button" className="button compact" disabled={budgets.length>=expenses.length} onClick={()=>{const next=expenses.find(c=>!budgets.some(b=>b.id===c.id));if(next)setBudgets(old=>[...old,{id:next.id,amount:'0.00'}])}}><Plus size={16}/>เพิ่มงบหมวด</button>
    </details>
    <details className="subsection"><summary>รายได้ครั้งเดียว ({additions.length})</summary>
      {additions.map(item=><div className="addition-row form-grid" key={item.id}>
        <label className="field full">ชื่อรายได้<input required value={item.name} onChange={e=>setAdditions(old=>replace(old,{...item,name:e.target.value}))}/></label>
        <DatePicker label="วันที่" value={item.date} onChange={date=>setAdditions(old=>replace(old,{...item,date}))}/>
        <label className="field">บาท<input inputMode="decimal" required value={item.amount} onChange={e=>setAdditions(old=>replace(old,{...item,amount:e.target.value}))}/></label>
        <SearchSelect label="หมวด" value={item.categoryId} options={income.map(c=>({value:c.id,label:c.name}))} onChange={categoryId=>setAdditions(old=>replace(old,{...item,categoryId}))}/>
        <button type="button" className="button danger" onClick={()=>setAdditions(old=>old.filter(a=>a.id!==item.id))}>นำออก</button>
      </div>)}
      <button type="button" className="button compact" onClick={()=>setAdditions(old=>[...old,{id:crypto.randomUUID(),date:bangkokToday(),name:'',amountMinor:0,amount:'',categoryId:draft.extraCategoryId}])}><Plus size={16}/>เพิ่มรายได้</button>
    </details>
    <details className="subsection"><summary>เงินสดตั้งต้น (ไม่บังคับ)</summary><div className="form-grid">{moneyField('opening','เงินสดต้นเดือน (บาท)',true)}<DatePicker label="เดือนตั้งต้น" mode="month" value={draft.openingMonth} onChange={openingMonth=>patch({openingMonth})}/></div></details>
  </Editor>
}

function PreferencesEditor({data,save,onClose}:{data:Workspace;save:Save;onClose:()=>void}){
  const [draft,setDraft]=useState(data.preferences)
  return <Editor title="การแสดงผล" description="ตั้งค่าการแสดงข้อมูลของ My Money" onClose={onClose} onSave={()=>save({key:'preferences',value:draft})}>
    <SearchSelect label="ช่วงคาดการณ์" searchable={false} value={String(draft.forecastMonths)}
      onChange={months=>setDraft(old=>({...old,forecastMonths:months==='6'?6:12}))}
      options={[{value:'6',label:'6 เดือน'},{value:'12',label:'12 เดือน'}]}/>
    <p className="muted small">ภาษาไทย · THB · เวลา Asia/Bangkok</p>
  </Editor>
}
function TripEditor({value,data,save,onClose}:{value:Trip;data:Workspace;save:Save;onClose:()=>void}){
 const [draft,setDraft]=useState(value)
 return <Editor title="จัดการทริป" description="วันที่อ้างอิงใช้แยกทริปชื่อซ้ำ ไม่จำกัดวันที่รายจ่าย" onClose={onClose} onSave={()=>save({key:'trips',value:{...data.trips,items:replace(data.trips.items,draft)}})}>
 <label className="field">ชื่อทริป<input required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
 <DatePicker label="วันที่อ้างอิง (ไม่บังคับ)" value={draft.startDate??''} onChange={value=>setDraft({...draft,startDate:value||null})} clearable/>
 <label className="checkline"><input type="checkbox" checked={draft.archived} onChange={e=>setDraft({...draft,archived:e.target.checked})}/>เก็บถาวร</label>
 </Editor>
}
type Edit={kind:'trip';value:Trip}|{kind:'category';value:Category;isNew:boolean}|{kind:'method';value:PaymentMethod;isNew:boolean}|{kind:'finance'|'preferences'}
export function SettingsPage({uid,accountEmail,data,refreshedAt,refresh,refreshing}:{uid:string;accountEmail:string;data:Workspace;refreshedAt:number;refresh:()=>void;refreshing:boolean}){
  const [edit,setEdit]=useState<Edit|null>(null)
  const [showArchived,setShowArchived]=useState(false)
  const [notice,setNotice]=useState('')
  const mutation=useMutation({mutationFn:(change:Change)=>{validateChange(data,change);return saveWorkspace(uid,change,data)},onSuccess:(next,change)=>{queryClient.setQueryData(workspaceKey(uid),next);if(change.key==='finance')void queryClient.invalidateQueries({queryKey:['uid',uid,'planningInputs'],exact:true,refetchType:'none'});setNotice('บันทึกการตั้งค่าแล้ว')}})
  const save:Save=async change=>{await mutation.mutateAsync(change)}
  const activeCategories=data.categories.items.filter(c=>!c.archived)
  const activeMethods=data.methods.items.filter(m=>!m.archived)
  const close=()=>setEdit(null)
  return <>
    <header className="page-heading section-banner settings-heading"><div><h1>ตั้งค่า</h1><p>จัดการข้อมูลพื้นฐานและประมาณการการเงิน</p></div><button type="button" className="button" disabled={refreshing||mutation.isPending||!!edit} onClick={refresh}><RefreshCw size={17} className={refreshing?'animate-spin':''}/>โหลดใหม่</button></header>
    <div className="settings-tools"><label className="checkline"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>แสดงข้อมูลที่เก็บถาวร</label><Link className="button" to="/reports">เปิดรายงาน</Link></div>
    {notice&&<p role="status" className="success-text status-message">{notice}</p>}
    <nav className="settings-jumps" aria-label="ไปยังส่วนตั้งค่า">
      {[['basics','ข้อมูลพื้นฐาน'],['budget','งบประมาณ'],['data-tools','จัดการข้อมูล']].map(([id,label])=>
        <button type="button" key={id} onClick={()=>{
          const target=document.getElementById(id)
          target?.focus({preventScroll:true})
          target?.scrollIntoView({block:'start'})
        }}>{label}</button>)}
    </nav>
    <div className="settings-layout">
      <div className="settings-stack">
        <h2 tabIndex={-1} id="basics" className="settings-group-label">ข้อมูลพื้นฐาน</h2>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><FolderOpen size={20}/></span><div><h2>หมวดหมู่</h2><p className="small muted">{activeCategories.length} หมวดที่ใช้งาน</p></div></div></div>
          {(['income','expense'] as const).map(type=><details className="master-group" key={type}><summary><span>{type==='income'?'รายรับ':'รายจ่าย'}</span><span className="small muted">{activeCategories.filter(c=>c.type===type).length} หมวด</span><ChevronDown size={17}/></summary>
            <div className="master-list">{ordered(data.categories.items.filter(c=>c.type===type&&(showArchived||!c.archived))).map(category=><div className="master-row" key={category.id}><span className="category-icon" style={{background:category.color+'1a',color:category.color}}>{category.icon}</span><div className="master-name"><strong>{category.name}</strong><p className="small muted">{ordered(category.children.filter(c=>showArchived||!c.archived)).map(c=>c.name+(c.archived?' (เก็บถาวร)':'')).join(' · ')||'ไม่มีหมวดย่อย'}</p>{category.archived&&<span className="tag"><Archive size={13}/>เก็บถาวร</span>}</div><button className="icon-button" type="button" aria-label={'แก้ไข '+category.name} onClick={()=>setEdit({kind:'category',value:category,isNew:false})} disabled={refreshing}><Pencil size={17}/></button></div>)}</div>
            <button className="button compact" type="button" disabled={refreshing} onClick={()=>setEdit({kind:'category',value:emptyCategory(type,data.categories.items),isNew:true})}><Plus size={17}/>เพิ่มหมวด{type==='income'?'รายรับ':'รายจ่าย'}</button>
          </details>)}
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><CreditCard size={20}/></span><div><h2>วิธีชำระและบัตร</h2><p className="small muted">{activeMethods.length} วิธีที่ใช้งาน</p></div></div><button type="button" className="button compact" disabled={refreshing} onClick={()=>setEdit({kind:'method',value:emptyMethod(data.methods.items),isNew:true})}><Plus size={17}/>เพิ่ม</button></div>
          <div className="master-list">{ordered(data.methods.items.filter(m=>showArchived||!m.archived)).map(method=><div className="master-row" key={method.id}><span className="category-icon" style={{background:method.color+'1a',color:method.color}}>{method.kind==='credit'?<CreditCard size={19}/>:<Wallet size={19}/>}</span><div className="master-name"><strong>{method.name}</strong><p className="small muted">{methodLabels[method.kind]}{method.provider?' · '+method.provider:''}{method.card?' · ตัด '+method.card.cutDay+' / จ่าย '+method.card.payDay:''}{method.paylater?' · ครบกำหนดวันที่ '+method.paylater.dueDay:''}</p>{method.archived&&<span className="tag">เก็บถาวร</span>}</div><button className="icon-button" type="button" aria-label={'แก้ไข '+method.name} onClick={()=>setEdit({kind:'method',value:method,isNew:false})} disabled={refreshing}><Pencil size={17}/></button></div>)}</div>
          {activeMethods.length===0&&<p className="small muted">ยังไม่มีวิธีชำระที่ใช้งาน</p>}
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><MapPin size={20}/></span><div><h2>ทริป</h2><p className="small muted">{data.trips.items.filter(t=>!t.archived).length} ทริปที่ใช้งาน</p></div></div><button type="button" className="button compact" disabled={refreshing} onClick={()=>setEdit({kind:'trip',value:{id:crypto.randomUUID(),name:'',startDate:null,archived:false}})}><Plus size={17}/>เพิ่ม</button></div><p className="small muted">เลือกทริปได้เมื่อบันทึกรายจ่าย ไม่บังคับ</p><details className="master-group trip-master-list"><summary><span>รายการทริป</span><span className="small muted">{data.trips.items.filter(t=>showArchived||!t.archived).length} ทริป</span><ChevronDown size={17}/></summary><div className="master-list">{data.trips.items.filter(t=>showArchived||!t.archived).map(t=><div className="master-row" key={t.id}><div className="master-name"><strong>{tripLabel(t)}</strong></div><button type="button" className="icon-button" disabled={refreshing} aria-label={'แก้ไข '+tripLabel(t)} onClick={()=>setEdit({kind:'trip',value:t})}><Pencil size={17}/></button></div>)}</div>{!data.trips.items.some(t=>showArchived||!t.archived)&&<p className="small muted">ไม่มีทริปที่แสดง</p>}</details></section>
      </div>
      <div className="settings-stack">
        <h2 tabIndex={-1} id="budget" className="settings-group-label">การเงินและข้อมูลบัญชี</h2>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><Wallet size={20}/></span><div><h2>รายได้และงบประมาณ</h2><p className="small muted">เริ่มใช้ {monthLabel(data.finance.effectiveMonth)}</p></div></div></div>
          <dl className="summary-list">{[['เงินเดือน',data.finance.salaryMinor],['รายได้ประจำอื่น',data.finance.extraMinor],['งบใช้จ่ายทั่วไป',data.finance.livingMinor],['รายจ่ายอื่นตามแผน',data.finance.otherMinor],['เป้าหมายเงินเหลือ',data.finance.targetMinor]].map(([label,amount])=><div key={label}><dt>{label}</dt><dd>{money(Number(amount))}</dd></div>)}</dl>
          <p className="small muted">งบหมวด {Object.keys(data.finance.categoryBudgets).length} หมวด · รายได้ครั้งเดียว {data.finance.additions.length} รายการ</p>
          <button className="button wide" type="button" disabled={refreshing} onClick={()=>setEdit({kind:'finance'})}>แก้ไขประมาณการ</button>
        </section>
        <section className="panel"><div className="panel-head"><div className="section-heading"><span className="metric-icon"><Settings size={20}/></span><div><h2>การแสดงผล</h2><p className="small muted">ภาษาไทย · บาท (THB)</p></div></div><button className="icon-button" aria-label="แก้ไขการแสดงผล" onClick={()=>setEdit({kind:'preferences'})} disabled={refreshing}><Pencil size={17}/></button></div><div className="setting-line"><span><CalendarDays size={18}/>ช่วงคาดการณ์</span><strong>{data.preferences.forecastMonths} เดือน</strong></div></section>
        <section className="panel"><div className="section-heading"><span className="connection-dot"/><div><h2>ข้อมูลส่วนตัว</h2>{accountEmail&&<p className="workspace-email">{accountEmail}</p>}<p className="small muted">เชื่อมต่อ Firebase · บัญชีเจ้าของ</p></div></div><p className="small muted">อัปเดตล่าสุด {new Date(refreshedAt).toLocaleString('th-TH-u-ca-gregory',{timeZone:'Asia/Bangkok'})}</p></section><Suspense fallback={<LoadingState title="กำลังโหลดเครื่องมือจัดการข้อมูล…"/>}><DataPanel uid={uid} workspace={data}/></Suspense>
      </div>
    </div>
    {edit?.kind==='trip'&&<TripEditor value={edit.value} data={data} save={save} onClose={close}/>}
    {edit?.kind==='category'&&<CategoryEditor value={edit.value} isNew={edit.isNew} data={data} save={save} onClose={close}/>}
    {edit?.kind==='method'&&<MethodEditor value={edit.value} isNew={edit.isNew} data={data} save={save} onClose={close}/>}
    {edit?.kind==='finance'&&<FinanceEditor data={data} save={save} onClose={close}/>}
    {edit?.kind==='preferences'&&<PreferencesEditor data={data} save={save} onClose={close}/>}
  </>
}
