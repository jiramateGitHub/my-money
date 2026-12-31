import { PurchaseLink } from './PurchaseLink'
import { reviewStatement } from './statementReview'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { CalendarDays, CreditCard, Pencil, Trash2, Wallet } from 'lucide-react'
import { bangkokToday, dateAt, shiftMonth, dateLabel, monthLabel } from '../../lib/dates'
import { money } from '../../lib/money'
import { sumMinor } from './domain'
import type { Workspace, PaymentMethod } from '../settings/schema'
import { forecastSlices, dueFor, planLocked, planStatus, stateLabel, statementTotal } from '../planning/domain'
import { planDebtSummary } from '../planning/allocation'
import type { Occurrence, Plan, PlanningData, Statement } from '../planning/domain'
import { PaymentEditor, OverduePaymentEditor, AdjustEditor } from '../planning/PaymentEditor'
import { StatementEditor } from '../planning/StatementEditor'
import { PlanEditor, ScheduleTable } from '../planning/PlanEditor'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import type { PlanningCommand } from '../planning/repository'
import type { Entry } from './domain'

const kindLabels:Record<Occurrence['kind'],string>={recurring:'รายจ่ายประจำ',once:'จ่ายครั้งเดียว',installment:'ผ่อนสินค้า',down:'เงินดาวน์',statement:'ใบแจ้งยอด',estimate:'รอใบแจ้งยอด',pending:'รอดำเนินการ',income:'รายรับตามแผน',other:'รายจ่ายอื่น',paylater:'ยอดบิลรายเดือน'}

type Dialog={type:'plan';plan?:Plan;kind?:Plan['kind']}|{type:'payment';event:Occurrence;edit?:Entry;partial?:boolean;plannedAmount?:number}|{type:'payOverdue';events:Occurrence[];estimateCount:number}|{type:'adjust';event:Occurrence}|{type:'statement';card:PaymentMethod;statement?:Statement;month?:string}|{type:'deletePayment';event:Occurrence;entry:Entry}|{type:'deleteStatement';statement:Statement}|{type:'status';plan:Plan;status:Plan['status']}|{type:'detail';plan:Plan}

export function UpcomingPanel({uid,workspace,data,events,month,onMonth,save,busy}:{uid:string;workspace:Workspace;data:PlanningData;events:Map<string,Occurrence>;month:string;onMonth:(month:string)=>void;save:(command:PlanningCommand)=>Promise<void>;busy:boolean}){
  const today=bangkokToday()
  const [params,setParams]=useSearchParams()
  const [dialog,setDialog]=useState<Dialog|null>(()=>{
    const event=events.get(params.get('pay')??'')
    if(event?.cashRemaining&&event.type==='expense'){
      if(event.kind!=='estimate'){
        const planned=forecastSlices(events,today).find(s=>s.event===event&&s.deferred===(params.get('slice')==='later'))
        return planned?{type:'payment',event,plannedAmount:planned.amount}:null
      }
      const card=workspace.methods.items.find(m=>m.id===event.cardId&&!m.archived)
      if(card)return {type:'statement',card,month:event.billingMonth}
    }
    const payment=params.get('payment')
    if(payment)for(const source of events.values()){
      const edit=source.payments.find(p=>p.id===payment)
      if(edit)return {type:'payment',event:source,edit}
    }
    return null
  })
  const dueId=useLocation().state?.dueId
  const selectedRow=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(!dueId||!selectedRow.current)return
    selectedRow.current.focus({preventScroll:true})
    selectedRow.current.scrollIntoView({block:'center'})
  },[dueId])
  const due=dueFor(events,month,today)
  const outstanding=due.filter(e=>e.cashRemaining>0).sort((a,b)=>Number(b.due<today)-Number(a.due<today)||a.due.localeCompare(b.due))
  const overdue=outstanding.filter(e=>e.due<today)
  const upcoming=outstanding.filter(e=>e.due>=today)
  const income=[...events.values()].filter(e=>e.type==='income'&&!e.cancelled&&e.due.startsWith(month))
  const history=due.filter(e=>!e.cashRemaining&&e.payments.length&&!e.statement)
  const payableOverdue=overdue.filter(e=>e.kind!=='estimate')
  const cards=workspace.methods.items.filter(m=>m.kind==='credit'&&(!m.archived||data.statements.some(s=>s.cardId===m.id)))
  const close=()=>{
    setDialog(null)
    if(params.has('pay')||params.has('payment'))setParams({tab:'due',month},{replace:true})
  }
  function pay(e:Occurrence){
    if(e.kind==='estimate'){const card=cards.find(c=>c.id===e.cardId);if(card)setDialog({type:'statement',card,month:e.billingMonth})}
    else setDialog({type:'payment',event:e})
  }
  function row(e:Occurrence){
    const method=workspace.methods.items.find(m=>m.id===(e.methodId??e.cardId))
    return <article className="plan-event" key={e.id}
      id={'due-'+e.id} ref={dueId===e.id?selectedRow:null} tabIndex={-1}>
      <div className="plan-event-main"><div className="plan-event-name"><strong>{e.name}</strong><p className="small muted">{method?.name??kindLabels[e.kind]} · ครบกำหนด {dateLabel(e.due)}</p><span className={'tag '+(e.cashRemaining&&e.date<today?'pending-tag':'')}>{stateLabel(e,today)}</span></div>
      <div className="plan-event-money"><strong>{money(e.cashRemaining||e.amount)}</strong><p className="small muted">ยอดเดิม {money(e.originalAmount)}</p>{e.paid>0&&<p className="small muted">จ่ายแล้ว {money(e.paid)} · คงเหลือ {money(e.remaining)}</p>}</div></div>
      <div className="plan-event-actions">{e.cashRemaining>0&&<button className="button primary compact" type="button" onClick={()=>pay(e)}>{e.kind==='estimate'?'ยืนยันใบแจ้งยอด':e.type==='income'?'รับเงิน':'ชำระ'}</button>}{e.type==='expense'&&e.cashRemaining>0&&e.remaining>0&&e.kind!=='estimate'&&<button className="button compact" type="button" onClick={()=>setDialog({type:'payment',event:e,partial:true})}>จ่ายบางส่วน</button>}{e.cashRemaining>0&&!e.pendingEntry&&e.kind!=='estimate'&&<button className="button compact" type="button" onClick={()=>setDialog({type:'adjust',event:e})}>เลื่อนกำหนด</button>}</div>
      {e.payments.length>0&&<details className="payment-history"><summary>ประวัติชำระ ({e.payments.length})</summary>{e.payments.map(p=><div className="payment-record" key={p.id}><div><strong>{money(p.amountMinor)}</strong><p className="small muted">{dateLabel(p.date)} · {p.title}</p></div><button className="icon-button" aria-label={'แก้ไขยอดชำระ '+p.title} onClick={()=>setDialog({type:'payment',event:e,edit:p})}><Pencil size={16}/></button><button className="icon-button danger" aria-label={'ลบยอดชำระ '+p.title} onClick={()=>setDialog({type:'deletePayment',event:e,entry:p})}><Trash2 size={16}/></button></div>)}</details>}
    </article>
  }
  return <>
    <section className="panel plan-period"><div><h2>รอชำระ</h2><p className="small muted">เดือนปัจจุบันรวมรายการเกินกำหนดไว้ด้านบน</p></div><DatePicker label="เดือน" mode="month" value={month} onChange={onMonth}/></section>
    <div className="ledger-summary"><section className="panel cash-card remaining"><div className="cash-label"><CalendarDays size={19}/>ยังต้องจ่าย</div><strong>{money(sumMinor(outstanding.map(e=>e.cashRemaining)))}</strong><p className="small muted">{outstanding.length} รายการ</p></section></div>
    {overdue.length>0&&<section className="panel"><div className="panel-head"><h2>เกินกำหนด</h2><button className="button primary compact" type="button" disabled={busy||!payableOverdue.length} onClick={()=>setDialog({type:'payOverdue',events:payableOverdue,estimateCount:overdue.length-payableOverdue.length})}>ชำระทั้งหมด</button></div>{overdue.map(row)}</section>}
    {upcoming.length>0&&<section className="panel">{upcoming.map(row)}</section>}
    {!outstanding.length&&<section className="panel state-box" role="status"><Wallet/><h3>ไม่มีรายการรอชำระในเดือนนี้</h3><p>เลือกเดือนอื่นเพื่อดูยอดที่ต้องชำระ</p></section>}
    {income.length>0&&<details className="panel"><summary>รายรับตามแผน ({income.length})</summary>{income.map(row)}</details>}
    {history.length>0&&<details className="panel"><summary>ชำระครบแล้ว ({history.length})</summary>{history.map(row)}</details>}
    {dialog?.type==='deleteStatement'&&<Editor title="ลบใบแจ้งยอด" description="งวดที่รวมและยอดยกมาจะกลับไปแสดงตามเดิม" onClose={close} saveLabel="ยืนยันลบ" onSave={()=>save({kind:'statement',statement:dialog.statement,remove:true})}><p>รอบ {monthLabel(dialog.statement.billingMonth)} · {money(statementTotal(dialog.statement))}</p></Editor>}
    {cards.length>0&&<section className="panel"><div className="panel-head"><h2>ใบแจ้งยอดบัตร</h2></div>{cards.map(card=><div key={card.id} className="statement-block"><div className="panel-head"><strong>{card.name}</strong><button className="button compact" type="button" disabled={card.archived} onClick={()=>setDialog({type:'statement',card})}><CreditCard size={16}/>ใบแจ้งยอด</button></div><StatementReview key={month} card={card} month={month} data={data} events={events}/>{[...events.values()].filter(e=>e.cardId===card.id&&(e.kind==='statement'||e.kind==='estimate')).map(e=><div key={e.id}>{outstanding.includes(e)?
        <div className="overview-row"><div><strong>{monthLabel(e.billingMonth??e.due.slice(0,7))}</strong><p className="muted small">คงเหลือ {money(e.remaining)}</p></div>
          <button type="button" className="button compact" onClick={()=>document.getElementById('due-'+e.id)?.focus()}>ดูรายการรอชำระ</button></div>
        :row(e)}{e.statement&&!e.directPaid&&!e.rolled&&<div className="heading-actions">
          <button type="button" className="button compact" onClick={()=>setDialog({type:'statement',card,statement:e.statement})}>แก้ไขใบแจ้งยอด</button>
          <button type="button" className="button compact danger" onClick={()=>setDialog({type:'deleteStatement',statement:e.statement!})}>ลบใบแจ้งยอด</button>
        </div>}{e.statement&&<p className="small muted">รอบ {monthLabel(e.statement.billingMonth)} · ก่อนหักชำระ {money(statementTotal(e.statement))}
        {card.card&&<Cutoff statement={e.statement} payments={e.payments} cutDay={card.card.cutDay}/>}</p>}</div>)}</div>)}</section>}
    {dialog?.type==='payment'&&<PaymentEditor uid={uid} workspace={workspace} event={dialog.event} edit={dialog.edit} partial={dialog.partial} plannedAmount={dialog.plannedAmount} onClose={close} save={async c=>{await save(c);close()}}/>}
    {dialog?.type==='payOverdue'&&<OverduePaymentEditor events={dialog.events} estimateCount={dialog.estimateCount} workspace={workspace} onClose={close} save={async c=>{await save(c);close()}}/>}
    {dialog?.type==='adjust'&&<AdjustEditor event={dialog.event} onClose={close} save={async c=>{await save(c);close()}}/>}
    {dialog?.type==='statement'&&<StatementEditor card={dialog.card} data={data} events={events} original={dialog.statement} initialMonth={dialog.month} onClose={close} save={async statement=>{await save({kind:'statement',statement,create:!dialog.statement});close()}}/>}
    {dialog?.type==='deletePayment'&&<Editor title="ลบยอดชำระ" description="ยอดคงเหลือจะเปิดกลับตามยอดที่ลบ" onClose={close} saveLabel="ยืนยันลบ" onSave={()=>save({kind:'payment',eventId:dialog.event.id,id:dialog.entry.id,amount:dialog.entry.amountMinor,date:dialog.entry.date,methodId:dialog.entry.paymentMethodId,edit:dialog.entry,remove:true})}><p>{dialog.entry.title} · {money(dialog.entry.amountMinor)}</p></Editor>}
  </>
}

export function DebtPanel({workspace,data,events,save}:{workspace:Workspace;data:PlanningData;events:Map<string,Occurrence>;save:(command:PlanningCommand)=>Promise<void>}){
  const today=bangkokToday()
  const [params,setParams]=useSearchParams()
  const [dialog,setDialog]=useState<Dialog|null>(()=>{
    const plan=data.plans.find(p=>p.id===params.get('plan'))
    return plan?{type:'plan',plan}:null
  })
  const close=()=>{
    setDialog(null)
    if(params.has('plan'))setParams({tab:'debt'},{replace:true})
  }
  const plans=data.plans.filter(p=>p.kind==='installment'||p.kind==='recurring'||p.kind==='once')
  const openPlans=plans.filter(p=>planDebtSummary(p,events).remainingScheduled>0||planStatus(p,events)==='active')
  function openPlan(id:string){
    const details=document.getElementById('debt-'+id)
    if(details instanceof HTMLDetailsElement){
      details.open=true
      details.querySelector('summary')?.focus()
      details.scrollIntoView({block:'start'})
    }
  }
  const missing=openPlans.filter(p=>p.kind==='installment'&&p.terms.debtType!=='loan'&&!p.terms.originTransactionId)
  const estimates=openPlans.filter(p=>p.kind==='installment'&&p.terms.confidence==='estimated')
  const donePlans=plans.filter(p=>!openPlans.includes(p))
  const paylater=[...events.values()].filter(e=>e.kind==='paylater'&&e.cashRemaining>0)
  const statements=[...events.values()].filter(e=>(e.kind==='statement'||e.kind==='estimate')&&e.cashRemaining>0)
  const paylaterGroups=[...new Set(paylater.map(e=>e.methodId??e.name))]
  function planCard(plan:Plan){
        const items=[...events.values()].filter(e=>e.ownerId===plan.id)
        const installments=items.filter(e=>e.kind==='installment')
        const done=installments.filter(e=>!e.remaining).length
        const summary=planDebtSummary(plan,events)
        const remainingScheduled=summary.remainingScheduled
        return <details className="plan-catalogue" id={'debt-'+plan.id} key={plan.id}><summary><div><strong>{plan.name}</strong><p className="small muted">{plan.kind==='installment'?plan.terms.debtType==='loan'?'ถอนเงินผ่อน / สินเชื่อ':'ผ่อนสินค้า':plan.kind==='recurring'?'รายจ่ายประจำ':'จ่ายครั้งเดียว'} · {workspace.methods.items.find(m=>m.id===plan.methodId)?.name??'ไม่ระบุผู้ให้บริการ'}</p>{plan.kind==='installment'&&<div className="plan-progress"><progress max={plan.terms.rows.length} value={done}/><span className="small muted">{done}/{plan.terms.rows.length} งวด</span></div>}</div><div className="plan-next"><strong>{money(remainingScheduled)}</strong><p className="small muted">ยอดคงเหลือ</p></div></summary>
          {plan.kind==='installment'&&plan.terms.debtType!=='loan'&&<PurchaseLink plan={plan} workspace={workspace} data={data} save={save}/>}
          <dl className="summary-list">{(plan.kind==='installment'?[['เงินต้นเดิม',plan.terms.principalMinor],['เงินต้นคงเหลือ',summary.remainingPrincipal],['ดอกเบี้ยรวม',summary.interest],['ค่าธรรมเนียมรวม',summary.fees],['ยอดงวดถัดไป',summary.nextAmount]]:[['ยอดงวดถัดไป',summary.nextAmount]]).map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===null||value===undefined?'ไม่ทราบ':money(Number(value))}</dd></div>)}</dl>
          <p className="small muted">{summary.nextDue?'ครบกำหนดถัดไป '+dateLabel(summary.nextDue):'ไม่มีภาระค้าง'}{plan.kind==='installment'?' · คาดว่าครบ '+dateLabel(plan.terms.rows.at(-1)!.dueDate):''}{summary.coveredRemaining?' · รวมในใบแจ้งยอด '+money(summary.coveredRemaining):''}</p>
          {plan.kind==='installment'&&<p className="small muted">{plan.terms.confidence==='estimated'?'ตารางประมาณการ':'ตารางที่บันทึกตามยอดระบุ'}</p>}
          {plan.kind==='installment'&&<ScheduleTable rows={plan.terms.rows}/>}
          <div className="heading-actions"><button className="button compact" type="button" onClick={()=>setDialog({type:'plan',plan})}><Pencil size={16}/>แก้ไข</button>{planStatus(plan,events)==='active'?<><button className="button compact" type="button" onClick={()=>setDialog({type:'status',plan,status:'paused'})}>พักแผน</button><button className="button danger compact" type="button" onClick={()=>setDialog({type:'status',plan,status:'cancelled'})}>ยกเลิกแผน</button></>:plan.status==='paused'?<button className="button compact" type="button" onClick={()=>setDialog({type:'status',plan,status:'active'})}>กลับมาใช้งาน</button>:null}</div>
        </details>
  }
  return <>
    <section className="panel"><div className="panel-head debt-head"><div><h2>หนี้และผ่อน</h2><p className="small muted">แสดงภาระจริงที่ยังค้าง ไม่เดายอดที่ไม่ทราบ</p></div><div className="heading-actions"><button className="button compact" type="button" onClick={()=>setDialog({type:'plan',kind:'recurring'})}>รายจ่ายประจำ</button><button className="button compact" type="button" onClick={()=>setDialog({type:'plan',kind:'once'})}>จ่ายครั้งเดียว</button><button className="button primary compact" type="button" onClick={()=>setDialog({type:'plan',kind:'installment'})}>เพิ่มแผนผ่อน</button></div></div></section>
    {(missing.length>0||estimates.length>0)&&<details className="panel"><summary className="plan-summary-trigger">ตรวจข้อมูลแผนผ่อน ({new Set([...missing,...estimates]).size} แผน)</summary>
      {openPlans.filter(p=>missing.includes(p)||estimates.includes(p)).map(p=><div key={p.id} className="overview-row">
        <div><strong>{p.name}</strong>
          {missing.includes(p)&&<p className="small muted">ยังไม่นับยอดซื้อ ให้เชื่อมรายการเดิมหรือเพิ่มข้อมูลการซื้อ</p>}
          {estimates.includes(p)&&<p className="small muted">ตารางประมาณการ ควรตรวจเทียบกับธนาคาร</p>}
        </div>
        <button type="button" className="button compact" onClick={()=>openPlan(p.id)} aria-label={'เปิดแผน '+p.name}>เปิดแผน</button>
      </div>)}
    </details>}
    <section className="panel"><h2>บัตรเครดิต</h2>{statements.length?statements.map(e=><div className="overview-row" key={e.id}><div><strong>{e.name}</strong><p className="small muted">{dateLabel(e.due)} · {e.kind==='estimate'?'ประมาณการ':'ใบแจ้งยอด'}</p></div><strong>{money(e.cashRemaining)}</strong></div>):<p className="small muted">ไม่มียอดบัตรค้าง</p>}</section>
    <section className="panel"><h2>สินค้าผ่อนและเงินกู้</h2>{openPlans.filter(p=>p.kind==='installment').map(planCard)}{!openPlans.some(p=>p.kind==='installment')&&<p className="small muted">ไม่มีรายการผ่อนค้าง</p>}</section>
    <section className="panel"><div className="panel-head"><h2>Pay Later</h2><Link className="button compact" to="/transactions?tab=debt&paylater=1">อัปเดตยอด</Link></div>{paylaterGroups.map(id=>{const rows=paylater.filter(e=>(e.methodId??e.name)===id);return <details key={String(id)}><summary className="overview-row"><div><strong>{workspace.methods.items.find(m=>m.id===id)?.name??id}</strong></div><strong>{money(sumMinor(rows.map(e=>e.remaining)))}</strong></summary><Link className="button compact" to={'/transactions?tab=debt&paylater=1&provider='+encodeURIComponent(id)}>อัปเดตยอดรายเดือน</Link>{rows.map(e=><div className="overview-row" key={e.id}><div><strong>{monthLabel(e.billingMonth??e.due.slice(0,7))}</strong><p className="small muted">ครบกำหนด {dateLabel(e.due)} · จ่ายแล้ว {money(e.paid)}</p></div><strong>{money(e.remaining)}</strong></div>)}</details>})}{!paylater.length&&<p className="small muted">ไม่มียอด Pay Later ค้าง</p>}</section>
    <section className="panel"><h2>ภาระประจำและรายการอื่น</h2>{openPlans.filter(p=>p.kind!=='installment').map(planCard)}{!openPlans.some(p=>p.kind!=='installment')&&<p className="small muted">ไม่มีภาระประจำค้าง</p>}</section>
    <details className="panel"><summary>ชำระครบแล้ว / ประวัติ ({donePlans.length})</summary>{donePlans.map(planCard)}</details>
    <p className="small muted">จัดการรายการจริงได้จากแท็บรอชำระ · <Link to="/planning">ดูประมาณการและทดลองแผน</Link></p>
    {dialog?.type==='plan'&&<PlanEditor workspace={workspace} original={dialog.plan} locked={!!dialog.plan&&planLocked(dialog.plan,events,data,today)} initialKind={dialog.kind??dialog.plan?.kind??'installment'} onClose={close} save={async plan=>{await save({kind:'plan',plan});close()}}/>}
    {dialog?.type==='status'&&<Editor title={dialog.status==='active'?'กลับมาใช้งาน':dialog.status==='paused'?'พักแผน':'ยกเลิกแผน'} onClose={close} onSave={()=>save({kind:'plan',plan:{...dialog.plan,status:dialog.status,inactiveFrom:dialog.status==='active'?null:today}})}><p>{dialog.plan.name}</p></Editor>}
  </>
}

function Cutoff({statement,payments,cutDay}:{statement:Statement;payments:Entry[];cutDay:number}){
  const cut=dateAt(statement.billingMonth,cutDay)
  const early=sumMinor(payments.filter(p=>!p.deletedAt&&p.date<=cut).map(p=>p.amountMinor))
  return <span> · ชำระถึง {dateLabel(cut)} {money(early)} · สุทธิวันตัดรอบ {money(statementTotal(statement)-early)}</span>
}

function StatementReview({card,month,data,events}:{card:PaymentMethod;month:string;data:PlanningData;events:Map<string,Occurrence>}){
  const [text,setText]=useState('')
  const purchases=data.entries.filter(e=>!e.deletedAt&&e.cardId===card.id&&e.billingMonth===month&&e.treatment==='cardPurchase')
  const dueMonth=card.card&&card.card.payDay<=card.card.cutDay?shiftMonth(month,1):month
  const dues=[...events.values()].filter(e=>e.cardId===card.id&&e.row&&e.date.startsWith(dueMonth))
  const rows=reviewStatement(text,purchases,dues)
  return <details className="subsection"><summary>ตรวจใบแจ้งยอด · รอบ {monthLabel(month)}</summary>
    <p className="small muted">วางเฉพาะบรรทัดรายการ KBank ที่มีวันที่ใช้และวันที่ลงบัญชี ระบบเทียบกับรายการบัตรในรอบนี้บนเครื่องเท่านั้น ไม่มีการบันทึกอัตโนมัติ</p>
    <label className="field">ข้อความจากใบแจ้งยอด<textarea rows={4} value={text} onChange={e=>setText(e.target.value)}/></label>
    {text&&<button className="button compact" type="button" onClick={()=>setText('')}>ล้างข้อความ</button>}
    <dl className="summary-list">{rows.map((row,i)=><div key={i}><dt style={{overflowWrap:'anywhere'}}>{row.label}</dt><dd>{row.status}</dd></div>)}</dl>
  </details>
}
