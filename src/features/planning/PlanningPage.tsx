import { useState,useMemo } from 'react'
import { useQuery,useMutation } from '@tanstack/react-query'
import { Link,useSearchParams } from 'react-router-dom'
import { CalendarDays, CircleCheck, Clock, ChevronLeft, ChevronRight, CreditCard, List, Plus, RefreshCw, Calculator, Wallet, Pencil, Trash2 } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { bangkokToday,currentMonth,dateLabel,monthLabel,shiftMonth } from '../../lib/dates'
import { dataError } from '../../lib/errors'
import { money } from '../../lib/money'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import type { Workspace,PaymentMethod } from '../settings/schema'
import type { Entry } from '../transactions/domain'
import { sumMinor,linked } from '../transactions/domain'
import { loadMonth,transactionsKey,tripTransactionsKey } from '../transactions/repository'
import { buildOccurrences,dueFor,stateLabel,matchingEntries,forecastPreview,statementTotal,planStatus,mergeEntries } from './domain'
import type { Occurrence,Plan,Statement,PlanningData } from './domain'
import { commitPlanning,loadPlanning,planningKey } from './repository'
import type { PlanningCommand } from './repository'
import { PlanEditor,ScheduleTable } from './PlanEditor'
import { PaymentEditor,OverduePaymentEditor,AdjustEditor } from './PaymentEditor'
import { StatementEditor } from './StatementEditor'

const kindLabels:Record<Occurrence['kind'],string>={recurring:'รายจ่ายประจำ',once:'จ่ายครั้งเดียว',installment:'ผ่อน / สินเชื่อ',down:'เงินดาวน์',statement:'ใบแจ้งยอด',estimate:'รอใบแจ้งยอด',pending:'รอดำเนินการ',income:'รายรับตามแผน',other:'รายจ่ายอื่น'}
type Dialog={type:'plan';plan?:Plan}|{type:'simulate'}|{type:'payment';event:Occurrence;edit?:Entry;initialEntry?:Entry}|{type:'payOverdue';events:Occurrence[];estimateCount:number}|{type:'adjust';event:Occurrence}|{type:'statement';card:PaymentMethod;statement?:Statement;month?:string}|{type:'deletePayment';event:Occurrence;entry:Entry}|{type:'deleteStatement';statement:Statement}|{type:'status';plan:Plan;status:Plan['status']}
function lockedPlan(plan:Plan,events:Map<string,Occurrence>,data:PlanningData,today:string){
 return [...events.values()].some(e=>e.ownerId===plan.id&&(e.date<today||e.historical||e.payments.length||e.coveredBy||data.adjustments.some(a=>a.occurrenceId===e.id)))
}
export default function PlanningPage({uid,workspace}:{uid:string;workspace:Workspace}){
 const [params,setParams]=useSearchParams()
 const [tab,setTab]=useState<'due'|'all'|'cards'>('due')
 const [month,setMonth]=useState(currentMonth)
 const [planMonth,setPlanMonth]=useState(currentMonth)
 const [typeFilter,setTypeFilter]=useState('')
 const [statusFilter,setStatusFilter]=useState('')
 const [dialog,setDialog]=useState<Dialog|null>(null)
 const [simulation,setSimulation]=useState<Plan|null>(null)
 const [notice,setNotice]=useState('')
 const [linkDismissed,setLinkDismissed]=useState(false)
 const today=bangkokToday()
 const result=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal)})
 const data=result.data
 const calculated=useMemo(()=>{
  try{return {events:data?buildOccurrences(data,workspace,today):new Map<string,Occurrence>(),error:null}}
  catch(error){return {events:new Map<string,Occurrence>(),error}}
 },[data,workspace,today])
 const events=calculated.events
 const sourceMonth=params.get('month')??currentMonth()
 const sourceId=params.get('entry')
 const linkMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(sourceMonth)?sourceMonth:currentMonth()
 const sourceQuery=useQuery({queryKey:transactionsKey(uid,linkMonth),queryFn:({signal})=>loadMonth(uid,linkMonth,signal),enabled:!!sourceId&&!linkDismissed})
 const source=sourceQuery.data?.find(e=>e.id===sourceId)
 const linkedEvent=params.get('occurrence')
 const currentEntries=useQuery({queryKey:transactionsKey(uid,currentMonth()),queryFn:({signal})=>loadMonth(uid,currentMonth(),signal),enabled:!!simulation})
 const mutation=useMutation({
  mutationFn:(command:PlanningCommand)=>{if(!data)throw Error('ข้อมูลยังโหลดไม่ครบ');return commitPlanning(uid,data,workspace,command)},
  onSuccess:async({data:next,entries})=>{
   await queryClient.cancelQueries({queryKey:planningKey(uid),exact:true})
   queryClient.setQueryData(planningKey(uid),next)
   for(const {entry,oldMonth} of entries){
    for(const m of new Set([entry.month,oldMonth].filter((v):v is string=>!!v))){
     const key=transactionsKey(uid,m)
     await queryClient.cancelQueries({queryKey:key,exact:true})
     if(queryClient.getQueryData<Entry[]>(key)!==undefined)queryClient.setQueryData<Entry[]>(key,old=>[...(old??[]).filter(e=>e.id!==entry.id),...(!entry.deletedAt&&entry.month===m?[entry]:[])])
     else await queryClient.invalidateQueries({queryKey:key,exact:true,refetchType:'active'})
    }
   }
   const trips=new Set(entries.map(({entry})=>entry.tripId))
   for(const tripId of trips)if(tripId)await queryClient.invalidateQueries({queryKey:tripTransactionsKey(uid,tripId)})
   setNotice('บันทึกข้อมูลแล้ว')
  }
 })
 const save=async(command:PlanningCommand)=>{await mutation.mutateAsync(command)}
 const close=()=>setDialog(null)
 const clearLink=()=>{setLinkDismissed(true);setParams({}, {replace:true})}
 const open=(d:Dialog)=>{setNotice('');setDialog(d)}
 if(result.isPending)return <section className="panel state-box" role="status">กำลังโหลดแผนและรายการที่เกี่ยวข้อง…</section>
 if(result.isError||calculated.error||!data)return <section className="panel state-box" role="alert"><h2>โหลดแผนไม่สำเร็จ</h2><p>{dataError(calculated.error??result.error)}</p><button className="button" onClick={()=>void result.refetch()}>ลองใหม่</button></section>
 const due=dueFor(events,month,today),outstanding=due.filter(e=>e.cashRemaining>0),settled=due.filter(e=>!e.cashRemaining)
 const overdue=outstanding.filter(e=>e.date<today)
 const payableOverdue=overdue.filter(e=>e.kind!=='estimate')
 const total=sumMinor(due.map(e=>e.amount)),paid=sumMinor(due.map(e=>Math.min(e.amount,e.paid))),rolled=sumMinor(due.map(e=>e.rolled)),remaining=sumMinor(outstanding.map(e=>e.cashRemaining))
 const cards=workspace.methods.items.filter(m=>m.kind==='credit'&&(!m.archived||data.statements.some(s=>s.cardId===m.id)||[...events.values()].some(e=>e.cardId===m.id&&e.remaining)))
 const cardFor=(id:string|undefined)=>cards.find(c=>c.id===id)
 function pay(e:Occurrence){
  if(e.kind==='estimate'){const card=cardFor(e.cardId);if(card)open({type:'statement',card,month:e.billingMonth})}
  else open({type:'payment',event:e})
 }
 function row(e:Occurrence){
  const category=workspace.categories.items.find(c=>c.id===e.categoryId)
  return <div className="plan-event" key={e.id}>
   <div className="plan-event-main"><span className="category-icon" style={{background:(category?.color??'#6366f1')+'1a'}}>{category?.icon??'📦'}</span><div className="plan-event-name"><strong>{e.name}</strong><p className="small muted">{dateLabel(e.due)} · {kindLabels[e.kind]}{e.estimated?' · ประมาณการ':''}</p>{e.due!==e.date&&<p className="small muted">ครบกำหนดเดิม {dateLabel(e.date)}</p>}<span className={'tag '+(e.cashRemaining&&e.date<today?'pending-tag':'')}>{stateLabel(e,today)}</span></div>
   <div className="plan-event-money"><strong>{money(e.cashRemaining||e.amount)}</strong><p className="small muted">{e.cashRemaining?'ยังต้องจ่าย':'ยอดตามกำหนด'}</p>{e.paid>0&&e.remaining>0&&<p className="small muted">จ่ายแล้ว {money(e.paid)}</p>}{e.rolled>0&&<p className="small muted">ยกยอด {money(e.rolled)}</p>}</div></div>
   <div className="plan-event-actions">{e.cashRemaining>0&&<button className="button primary compact" type="button" onClick={()=>pay(e)}>{e.kind==='estimate'?'ยืนยันใบแจ้งยอด':e.type==='income'?'รับเงิน':'ชำระ'}</button>}{e.cashRemaining>0&&!e.pendingEntry&&e.kind!=='estimate'&&<button className="button compact" type="button" onClick={()=>open({type:'adjust',event:e})}>ปรับกำหนด</button>}{e.pendingEntry&&<Link className="button compact" to="/transactions">ดูรายการเดิม</Link>}</div>
   {e.payments.length>0&&<details className="payment-history"><summary>ประวัติชำระ ({e.payments.length})</summary>{e.payments.map(p=><div className="payment-record" key={p.id}><div><strong>{money(p.amountMinor)}</strong><p className="small muted">{dateLabel(p.date)} · {p.title}</p></div><button className="icon-button" aria-label={'แก้ไขยอดชำระ '+p.title} onClick={()=>open({type:'payment',event:e,edit:p})}><Pencil size={16}/></button><button className="icon-button danger" aria-label={'ลบยอดชำระ '+p.title} onClick={()=>open({type:'deletePayment',event:e,entry:p})}><Trash2 size={16}/></button></div>)}</details>}
  </div>
 }
 const planRows=data.plans.filter(p=>!typeFilter||p.kind===typeFilter).filter(p=>!statusFilter||planStatus(p,events)===statusFilter)
 const matches=source&&!linked(source)?[...events.values()].filter(e=>Math.abs(Date.parse(e.date)-Date.parse(source.date))<=45*86400000&&!e.cancelled&&!e.coveredBy&&!e.historical&&!e.pendingEntry&&e.kind!=='estimate'&&e.remaining>0&&matchingEntries(e,[source]).length).sort((a,b)=>Math.abs(a.amount-source.amountMinor)-Math.abs(b.amount-source.amountMinor)||a.date.localeCompare(b.date)): []
 const linkedTarget=linkedEvent?events.get(linkedEvent):undefined
 let simulationRows:{month:string;before:number;after:number}[]=[]
 if(simulation?.kind==='installment'&&currentEntries.data){
  const last=simulation.terms.rows.at(-1)!.dueDate
  const count=Math.min(97,Math.max(1,(Number(last.slice(0,4))-Number(today.slice(0,4)))*12+Number(last.slice(5,7))-Number(today.slice(5,7))+1))
  const input=mergeEntries(data.entries,currentEntries.data)
  const through=shiftMonth(currentMonth(),count-1)
  const before=forecastPreview(buildOccurrences(data,workspace,today,through),input,workspace.finance,today,count,data.financeHistory)
  const after=forecastPreview(buildOccurrences({...data,plans:[...data.plans,simulation]},workspace,today,through),input,workspace.finance,today,count,data.financeHistory)
  simulationRows=before.map((v,i)=>({month:v.month,before:v.remaining,after:after[i].remaining})).filter(v=>v.month>=simulation.terms.rows[0].dueDate.slice(0,7))
 }
 return <>
 <header className="page-heading section-banner plan-heading"><div><h1>แผนการเงิน</h1><p>จัดการกำหนดจ่าย ภาระผ่อน และใบแจ้งยอดบัตร</p></div><div className="heading-actions"><button className="button" onClick={()=>open({type:'simulate'})}><Calculator size={18}/>ลองผ่อนเพิ่ม</button><button className="button primary" onClick={()=>open({type:'plan'})}><Plus size={18}/>เพิ่มแผนจ่าย</button></div></header>
 {notice&&<p className="success-text" role="status">{notice}</p>}
 <div className="planning-tabs" role="group" aria-label="มุมมองแผนการเงิน">{([{key:'due',label:'กำหนดจ่าย',icon:CalendarDays,count:outstanding.length},{key:'all',label:'แผนทั้งหมด',icon:List,count:data.plans.length},{key:'cards',label:'ใบแจ้งยอดบัตร',icon:CreditCard,count:cards.length}] as const).map(({key,label,icon:Icon,count})=><button type="button" key={key} className={'plan-tab '+(tab===key?'active':'')} aria-pressed={tab===key} onClick={()=>setTab(key)}><Icon size={19}/><span>{label}</span><small>{count}</small></button>)}</div>
 {(sourceId||linkedEvent)&&!linkDismissed&&<section className="panel"><div className="panel-head"><h2>{linkedEvent?'รายการที่เชื่อมกับแผน':'เชื่อมรายการกับแผน'}</h2><button className="button compact" onClick={clearLink}>ปิด</button></div>{linkedTarget?row(linkedTarget):sourceQuery.isPending&&sourceId?<p>กำลังโหลดรายการ…</p>:source?<><p className="small muted">{source.title} · {money(source.amountMinor)} · เลือกแผนที่ตรงกัน ไม่เชื่อมอัตโนมัติ</p>{matches.length?matches.map(e=><div key={e.id} className="payment-record"><div>{e.name}<p className="small muted">{dateLabel(e.date)} · คงเหลือ {money(e.remaining)}</p></div><button className="button compact" onClick={()=>open({type:'payment',event:e,initialEntry:source})}>เลือก</button></div>):<p className="small muted">ไม่พบแผนที่ตรงหมวดหมู่ ประเภท และช่วงวันที่ใกล้เคียง (±45 วัน)</p>}</>:<p className="small muted">ไม่พบรายการที่เลือก กรุณาโหลดข้อมูลใหม่</p>}</section>}
 {tab==='due'&&<>
 <section className="panel plan-period"><div><h2>กำหนดจ่ายตามเดือน</h2><p className="small muted">รวมยอดเกินกำหนดในเดือนปัจจุบัน</p></div><div className="month-navigation"><button className="icon-button" aria-label="เดือนก่อนหน้า" onClick={()=>setMonth(shiftMonth(month,-1))}><ChevronLeft size={19}/></button><DatePicker label="เดือน" mode="month" value={month} onChange={m=>{if(m<=shiftMonth(currentMonth(),97))setMonth(m)}}/><button className="icon-button" aria-label="เดือนถัดไป" disabled={month>=shiftMonth(currentMonth(),97)} onClick={()=>setMonth(shiftMonth(month,1))}><ChevronRight size={19}/></button></div><button className="icon-button" aria-label="โหลดแผนใหม่" disabled={result.isFetching||mutation.isPending} onClick={()=>void result.refetch()}><RefreshCw size={18} className={result.isFetching?'animate-spin':''}/></button></section>
 <div className="ledger-summary"><section className="panel cash-card"><div className="cash-label"><CalendarDays size={19}/>ยอดตามกำหนด</div><strong>{money(total)}</strong><p className="small muted">{due.length} รายการ</p></section><section className="panel cash-card income"><div className="cash-label"><CircleCheck size={19}/>จ่ายแล้ว</div><strong>{money(paid)}</strong><p className="small muted">{rolled? 'ยกยอด '+money(rolled):settled.length+' รายการปิดแล้ว'}</p></section><section className="panel cash-card remaining"><div className="cash-label"><Clock size={19}/>ยังต้องจ่าย</div><strong>{money(remaining)}</strong><p className="small muted">{outstanding.length} รายการ</p></section></div>
 <div className="plan-workspace plan-due-workspace">
   <section className="panel plan-overdue settings-stack plan-due-main">
    <div className="panel-head"><h2>เกินกำหนด</h2><div className="heading-actions">
     <span className="tag">{overdue.length} รายการ</span>
     {payableOverdue.length>0&&<button type="button" className="button primary compact" disabled={mutation.isPending} onClick={()=>open({type:'payOverdue',events:payableOverdue,estimateCount:overdue.length-payableOverdue.length})}>ชำระทั้งหมด</button>}
    </div></div>
    {overdue.length?overdue.map(row):<p className="small muted">ไม่มีรายการเกินกำหนด</p>}
   </section>
   <section className="panel plan-outstanding settings-stack plan-due-side"><h2>ยอดค้างตามประเภท</h2><dl className="summary-list">{Object.entries(kindLabels).map(([kind,label])=>({kind,label,amount:sumMinor(outstanding.filter(e=>e.kind===kind).map(e=>e.cashRemaining))})).filter(v=>v.amount>0).map(v=><div key={v.kind}><dt>{v.label}</dt><dd>{money(v.amount)}</dd></div>)}</dl>{!remaining&&<p className="small muted">ไม่มียอดค้าง</p>}</section>
   <section className="panel plan-upcoming"><h2>กำลังจะถึงกำหนด</h2>{outstanding.filter(e=>e.date>=today).map(row)}{!outstanding.some(e=>e.date>=today)&&<div className="state-box plan-empty"><Wallet/><p>ไม่มีรายการที่ต้องจ่ายเพิ่ม</p></div>}</section>
   <section className="panel plan-settled"><details><summary className="plan-summary-trigger">จ่ายครบ / ปิดแล้ว ({settled.length})</summary>{settled.map(row)}</details></section>
   <section className="panel plan-income"><details><summary className="plan-summary-trigger">รายรับตามแผน</summary>{[...events.values()].filter(e=>e.type==='income'&&!e.cancelled&&e.due.startsWith(month)).map(row)}</details></section>
 </div>
 </>}
 {tab==='all'&&<section className="panel"><div className="panel-head"><h2>แผนทั้งหมด</h2><span className="tag">{planRows.length} แผน</span></div><div className="form-grid">
  <SearchSelect label="ประเภท" searchable={false} value={typeFilter} onChange={setTypeFilter}
   options={[{value:'',label:'ทั้งหมด'},{value:'recurring',label:'รายจ่ายประจำ'},{value:'once',label:'จ่ายครั้งเดียว'},{value:'installment',label:'ผ่อน / สินเชื่อ'}]}/>
  <SearchSelect label="สถานะ" searchable={false} value={statusFilter} onChange={setStatusFilter}
   options={[{value:'',label:'ทั้งหมด'},{value:'active',label:'ใช้งาน'},{value:'paused',label:'พักแผน'},{value:'cancelled',label:'ยกเลิก'},{value:'complete',label:'สิ้นสุด'}]}/>
 </div>
  {planRows.some(p=>p.kind==='recurring')&&<div className="form-grid subsection"><DatePicker label="เดือนของแผนรายจ่ายประจำ" mode="month" value={planMonth} onChange={setPlanMonth}/><p className="small muted">รวมรายการที่เคยชำระและรายการค้างถึงวันนี้ แม้อยู่คนละเดือน</p></div>}
  {!planRows.length&&<div className="state-box"><CalendarDays/><p>ยังไม่มีแผนที่ตรงตัวกรอง</p></div>}
 {planRows.map(p=>{
  const items=[...events.values()].filter(e=>e.ownerId===p.id).sort((a,b)=>a.date.localeCompare(b.date)),openItems=items.filter(e=>!e.cancelled&&e.remaining>0),next=openItems[0],installments=items.filter(e=>e.kind==='installment'),done=installments.filter(e=>!e.remaining).length
  const visibleItems=p.kind==='recurring'
   ?items.filter(e=>e.due.startsWith(planMonth)||e.payments.length||e.cashRemaining>0&&e.date<=today)
   :items
 return <details className="plan-catalogue" key={p.id}><summary><div><strong>{p.name}</strong><p className="small muted">{kindLabels[p.kind]} · {workspace.categories.items.find(c=>c.id===p.categoryId)?.name??p.categoryId} · {planStatus(p,events)==='active'?'ใช้งาน':p.status==='paused'?'พักแผน':p.status==='cancelled'?'ยกเลิก':'สิ้นสุด'}</p>{p.kind==='installment'&&<div className="plan-progress"><progress max={p.terms.rows.length} value={done}/><span className="small muted">{done}/{p.terms.rows.length} งวด</span></div>}</div><div className="plan-next"><strong>{money(p.kind==='recurring'?p.terms.amountMinor:sumMinor(openItems.map(e=>e.remaining)))}</strong><p className="small muted">{next?'ถัดไป '+dateLabel(next.due):'ไม่มีภาระค้าง'}</p></div></summary><div className="heading-actions"><button className="button compact" onClick={()=>open({type:'plan',plan:p})}><Pencil size={16}/>แก้ไข</button>{planStatus(p,events)==='active'?<><button className="button compact" onClick={()=>open({type:'status',plan:p,status:'paused'})}>พักแผน</button><button className="button danger compact" onClick={()=>open({type:'status',plan:p,status:'cancelled'})}>ยกเลิกแผน</button></>:p.status==='paused'?<button className="button compact" onClick={()=>open({type:'status',plan:p,status:'active'})}>กลับมาใช้งาน</button>:null}</div>{p.kind==='installment'&&<ScheduleTable rows={p.terms.rows}/>}<details className="payment-history"><summary>รายการตามกำหนด ({visibleItems.length})</summary>{visibleItems.length?visibleItems.map(row):<p className="small muted">ไม่มีรายการตามกำหนดที่จะแสดง</p>}</details></details>
 })}
 </section>}
 {tab==='cards'&&<div className="plan-cards">{!cards.length?<section className="panel state-box"><CreditCard/><h2>ยังไม่มีบัตรเครดิต</h2><p>เพิ่มบัตรและวันตัดรอบในตั้งค่า</p><Link className="button primary" to="/settings">ไปตั้งค่า</Link></section>:cards.map(card=><section className="panel" key={card.id}><div className="panel-head"><div className="section-heading"><span className="metric-icon"><CreditCard size={20}/></span><div><h2>{card.name}</h2><p className="small muted">{card.provider} · ตัด {card.card?.cutDay} / จ่าย {card.card?.payDay}</p></div></div><button className="button compact" disabled={card.archived} onClick={()=>open({type:'statement',card})}><Plus size={16}/>ใบแจ้งยอด</button></div>{[...events.values()].filter(e=>e.cardId===card.id&&(e.kind==='statement'||e.kind==='estimate')).sort((a,b)=>b.date.localeCompare(a.date)).map(e=><div key={e.id} className="statement-block"><div className="small muted">รอบตัด {monthLabel(e.billingMonth!)}</div>{row(e)}{e.statement&&<><p className="small muted">ยอดซื้อ {money(e.statement.purchasesMinor)} · ค่าธรรมเนียม {money(e.statement.feesMinor)} · รวม {e.statement.covered.length} งวด</p>{e.statement.minimumMinor!==null&&<p className="small muted">ขั้นต่ำ {money(e.statement.minimumMinor)}{e.statement.plannedPaymentMinor!==null?' · วางแผน '+money(e.statement.plannedPaymentMinor):''}</p>}<div className="heading-actions"><button className="button compact" disabled={!!e.directPaid||!!e.rolled} onClick={()=>open({type:'statement',card,statement:e.statement})}>แก้ไขใบแจ้งยอด</button><button className="button compact danger" disabled={!!e.directPaid||!!e.rolled} onClick={()=>open({type:'deleteStatement',statement:e.statement!})}>ลบใบแจ้งยอด</button></div></>}</div>)}{![...events.values()].some(e=>e.cardId===card.id&&(e.kind==='statement'||e.kind==='estimate'))&&<p className="small muted">ยังไม่มีใบแจ้งยอดหรือยอดซื้อ</p>}</section>)}</div>}
 {simulation&&<section className="panel"><div className="panel-head"><h2>ผลจำลอง · {simulation.name}</h2><button className="button compact" onClick={()=>setSimulation(null)}>ปิด</button></div>{currentEntries.isPending?<p>กำลังโหลดรายการเดือนนี้…</p>:currentEntries.isError?<p className="error-text">{dataError(currentEntries.error)} <button className="button" onClick={()=>void currentEntries.refetch()}>ลองใหม่</button></p>:simulationRows.length>0?<><p className="muted small">ประมาณการจากรายได้ งบ และแผนที่ตั้งไว้ (เดือนที่ไม่มีสมมติฐานจะไม่รวมรายได้/งบที่ไม่ทราบ; ยังไม่บันทึกแผน) · ติดลบ {simulationRows.filter(r=>r.after<0).length} เดือน · ต่ำกว่าเป้าแต่ไม่ติดลบ {simulationRows.filter(r=>r.after>=0&&r.after<workspace.finance.targetMinor).length} เดือน</p><div className="schedule-scroll"><table><thead><tr><th>เดือน</th><th>ก่อนผ่อน</th><th>หลังผ่อน</th></tr></thead><tbody>{simulationRows.map(r=><tr key={r.month}><td>{monthLabel(r.month)}</td><td>{money(r.before)}</td><td className={r.after<0?'expense-text':''}>{money(r.after)}</td></tr>)}</tbody></table></div><button className="button primary" disabled={mutation.isPending} onClick={()=>open({type:'plan',plan:simulation})}>บันทึกเป็นแผนจ่าย</button></>:<p>เลือกช่วงงวดที่อยู่ในระยะคาดการณ์</p>}</section>}
 {dialog?.type==='plan'&&<PlanEditor workspace={workspace} original={dialog.plan} locked={!!dialog.plan&&data.plans.some(p=>p.id===dialog.plan?.id)&&lockedPlan(dialog.plan,events,data,today)} onClose={close} save={async plan=>{await save({kind:'plan',plan});setTab('all');setSimulation(null)}}/>}
 {dialog?.type==='simulate'&&<PlanEditor workspace={workspace} simulate onClose={close} save={async()=>{}} onSimulation={setSimulation}/>}
 {dialog?.type==='payment'&&<PaymentEditor uid={uid} workspace={workspace} event={dialog.event} edit={dialog.edit} initialEntry={dialog.initialEntry} onClose={close} save={async c=>{await save(c);if(sourceId)clearLink()}}/>}
 {dialog?.type==='payOverdue'&&<OverduePaymentEditor events={dialog.events} estimateCount={dialog.estimateCount} workspace={workspace} onClose={close} save={save}/>}
 {dialog?.type==='adjust'&&<AdjustEditor event={dialog.event} onClose={close} save={save}/>}
 {dialog?.type==='statement'&&<StatementEditor card={dialog.card} data={data} events={events} original={dialog.statement} initialMonth={dialog.month} onClose={close} save={async statement=>{await save({kind:'statement',statement,create:!dialog.statement});setTab('cards')}}/>}
 {dialog?.type==='deletePayment'&&<Editor title="ลบยอดชำระ" description="ยอดคงเหลือจะเปิดกลับตามยอดที่ลบ" onClose={close} saveLabel="ยืนยันลบ" onSave={()=>save({kind:'payment',eventId:dialog.event.id,id:dialog.entry.id,amount:dialog.entry.amountMinor,date:dialog.entry.date,methodId:dialog.entry.paymentMethodId,edit:dialog.entry,remove:true})}><p>{dialog.entry.title} · {money(dialog.entry.amountMinor)}</p></Editor>}
 {dialog?.type==='deleteStatement'&&<Editor title="ลบใบแจ้งยอด" description="งวดที่รวมและยอดยกมาจะกลับไปแสดงตามเดิม" onClose={close} saveLabel="ยืนยันลบ" onSave={()=>save({kind:'statement',statement:dialog.statement,remove:true})}><p>รอบ {monthLabel(dialog.statement.billingMonth)} · {money(statementTotal(dialog.statement))}</p></Editor>}
 {dialog?.type==='status'&&<Editor title={dialog.status==='active'?'กลับมาใช้งาน':dialog.status==='paused'?'พักแผน':'ยกเลิกแผน'} description={dialog.status==='active'?'รอบที่พักไว้จะกลับมาเป็นภาระตามกำหนดเดิม':'หยุดรอบตั้งแต่วันนี้ ไม่ลบประวัติหรือยอดที่ชำระแล้ว'} onClose={close} onSave={()=>save({kind:'plan',plan:{...dialog.plan,status:dialog.status,inactiveFrom:dialog.status==='active'?null:today}})}><p>{dialog.plan.name}</p></Editor>}
 </>
}
