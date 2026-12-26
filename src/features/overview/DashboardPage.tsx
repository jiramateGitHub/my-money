import { useState,useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays,Plus,ArrowRight,Target } from 'lucide-react'
import { bangkokToday,monthLabel,dateLabel,shiftMonth } from '../../lib/dates'
import { money } from '../../lib/money'
import { sumMinor,cashTotals,sortEntries } from '../transactions/domain'
import { buildOccurrences,dueFor,forecastPreview,mergeEntries } from '../planning/domain'
import type { Workspace } from '../settings/schema'
import { useFinancialData } from './useFinancialData'
import { CashSummary,LoadState,RefreshAction } from './OverviewUI'
import { dashboardMetrics } from './metrics'
import type { Entry } from '../transactions/domain'

function openingMonths(start:string,current:string){const months:string[]=[];for(let m=start;m<current&&months.length<121;m=shiftMonth(m,1))months.push(m);return months}
export default function DashboardPage({uid,workspace}:{uid:string;workspace:Workspace}){
 const today=bangkokToday(),current=today.slice(0,7)
 const [horizon,setHorizon]=useState(workspace.preferences.forecastMonths)
 const [focus,setFocus]=useState(current)
 const [loadOpening,setLoadOpening]=useState(false)
 const previous=openingMonths(workspace.finance.openingMonth,current)
 const openingEnabled=workspace.finance.openingCashMinor!==null&&loadOpening&&previous.length<=12
 const months=[current,...(openingEnabled?previous:[])]
 const data=useFinancialData(uid,months)
 const calculated=useMemo(()=>{
  try{
  if(!data.complete||!data.planning)return {model:null,error:null}
  const planning=data.planning,entries=mergeEntries(planning.entries,data.entries)
  const events=buildOccurrences(planning,workspace,today)
  const rows=forecastPreview(events,entries,workspace.finance,today,horizon,planning.financeHistory)
  const due=dueFor(events,current,today).filter(e=>e.cashRemaining>0)
  const milestones=planning.plans.filter(p=>p.kind==='installment'&&p.status==='active').map(p=>({plan:p,open:[...events.values()].filter(e=>e.ownerId===p.id&&e.kind==='installment'&&e.remaining>0&&!e.cancelled)})).filter(p=>p.open.length).sort((a,b)=>a.open.at(-1)!.date.localeCompare(b.open.at(-1)!.date)).slice(0,3)
  const recent=sortEntries(data.entries.filter(e=>e.month===current&&!e.deletedAt&&e.status==='settled'&&e.date<=today)).slice(0,5)
  return {model:{rows,due,milestones,recent},error:null}
  }catch(error){return {model:null,error}}
 },[data.complete,data.planning,data.entries,workspace,today,horizon,current])
 const model=calculated.model
 const selected=model?.rows.find(r=>r.month===focus)??model?.rows[0]
 const now=model?.rows[0]
 const base=workspace.finance
 const canRun=base.openingCashMinor!==null&&base.openingMonth<=current&&(!previous.length||openingEnabled)&&data.complete
 let running:number|null=canRun?base.openingCashMinor!+sumMinor(previous.map(month=>{const t=cashTotals(data.entries.filter(e=>e.month===month),today);return t.cashIn-t.cashOut})):null
 const runningRows=model?.rows.map(r=>{if(base.openingCashMinor!==null&&r.month===base.openingMonth&&r.month>current)running=base.openingCashMinor;if(running!==null)running=sumMinor([running,r.remaining,r.financing]);return running})??[]
  const metrics=model&&data.planning?dashboardMetrics({today,finance:workspace.finance,entries:mergeEntries(data.planning.entries,data.entries),openingEntries:data.entries,events:buildOccurrences(data.planning,workspace,today),planning:data.planning,openingLoaded:canRun||workspace.finance.openingCashMinor===null}):null
  const futureMonths=model?.rows.slice(0,6)??[]
  const budget=now?.budgetLimit??0
 const budgetLines=now?[...now.budgets.map(b=>({...b,name:workspace.categories.items.find(c=>c.id===b.id)?.name??b.id})),{...now.otherBudget,id:'unallocated',name:'ส่วนไม่แยกหมวด'}]:[]
 const visibleBudgets=budgetLines.filter(b=>b.limit||b.used)
 const latest=(e:Entry)=>workspace.categories.items.find(c=>c.id===e.categoryId)?.name??e.categoryId
 return <>
 <header className="page-heading dashboard-heading">
   <div><h1>ภาพรวมการเงิน</h1><p>{dateLabel(today)}</p></div>
   <div className="dashboard-tools">
     <RefreshAction updatedAt={data.updatedAt} fetching={data.fetching} refresh={data.refresh}/>
     <div className="heading-actions">
       <Link className="button" to="/transactions?paylater=1">อัปเดต Pay Later</Link>
       <Link className="button" to="/transactions?add=income"><Plus size={17}/>รายรับ</Link>
       <Link className="button primary" to="/transactions?add=expense"><Plus size={17}/>รายจ่าย</Link>
     </div>
   </div>
 </header>
 {!model||!now||!selected?<LoadState error={calculated.error??data.error} loaded={data.loaded} total={months.length} refresh={data.refresh} fetching={data.fetching}/>:<>
 <section className="forecast-hero"><div><p className="hero-kicker">{metrics?.spendableLabel??'เงินที่ยังใช้ได้เดือนนี้'}</p><h2>{metrics?.spendableLabel??'เงินที่ยังใช้ได้'}</h2><strong className="forecast-value">{money(metrics?.spendable??now.remaining)}</strong><p>{metrics?.cashBaseKnown?'คำนวณจากเงินคงเหลือจริง หักภาระที่ยังไม่จ่ายและงบทั่วไปที่เหลือ':'ยังไม่ทราบยอดบัญชีจริง จึงแสดงประมาณการจากรายรับจริง รายรับที่ยังไม่ได้รับ และภาระที่ทราบ'}{now.remaining<0?' · คาดว่าติดลบ':''}</p></div><div className="hero-facts"><div><span>{metrics?.cashBaseLabel??'เงินคงเหลือ'}</span><strong>{metrics?.cashBase===null||metrics?.cashBase===undefined?'ยังไม่ทราบ':money(metrics.cashBase)}</strong></div><div><span>ภาระที่ยังต้องจ่าย</span><strong>{money(metrics?.committed??0)}</strong></div><div><span>รายรับจริงเดือนนี้</span><strong>{money(now.actualIncome)}</strong></div><div><span>รายรับคาดการณ์ที่ยังไม่ได้รับ</span><strong>{money(now.expectedIncome)}</strong></div></div></section>
 <div className="heading-actions dashboard-quick"><Link className="button primary" to="/transactions?add=expense">เพิ่มรายจ่าย</Link><Link className="button" to="/transactions?add=income">เพิ่มรายรับ</Link><Link className="button" to="/transactions?paylater=1">อัปเดต Pay Later</Link></div>
 <section className="panel"><div className="panel-head"><div><h2>งบใช้จ่ายทั่วไป</h2><p className="small muted">เงินสด/โอน/เดบิตจริงและรอจ่ายทั่วไป · ไม่รวมแผนแยก</p></div><Link className="button compact" to="/settings">ตั้งงบ</Link></div><div className="budget-head"><strong>งบเหลือ {money(now.living)}</strong><span className="small muted">ใช้ไป {money(now.budgetUsed)} จาก {money(budget)}</span></div><progress className="budget-progress" max={budget||1} value={Math.min(budget,now.budgetUsed)}/>{visibleBudgets.length>0&&<details><summary className="plan-summary-trigger">งบแยกตามหมวด</summary>{visibleBudgets.map(b=><div className="budget-detail" key={b.id}><span>{b.name}</span><strong className={b.used>b.limit?'expense-text':''}>{money(b.used)} / {money(b.limit)}</strong><progress max={b.limit||1} value={Math.min(b.used,b.limit)}/></div>)}</details>}</section>
 <CashSummary earned={now.actualIncome} out={now.actualOut} net={sumMinor(model.due.map(e=>e.cashRemaining))} label="ยังต้องจ่ายตามแผน" detail={model.due.length+' รายการ · เกินกำหนด '+model.due.filter(e=>e.date<today).length+' รายการ'}/>
 <div className="overview-grid"><section className="panel"><div className="panel-head"><h2>รายการที่ต้องจัดการ</h2><Link className="button compact" to="/transactions?tab=due">รอชำระ<ArrowRight size={15}/></Link></div>{model.due.length?[...model.due].sort((a,b)=>Number(b.date<today)-Number(a.date<today)||a.due.localeCompare(b.due)).slice(0,5).map(e=><Link className="overview-row" key={e.id} to="/transactions?tab=due"><CalendarDays size={19}/><div><strong>{e.name}</strong><p className="small muted">{dateLabel(e.due)}{e.date<today?' · เกินกำหนด':''} · จ่ายแล้ว {money(e.paid)}</p></div><strong>{money(e.cashRemaining)}</strong></Link>):<p className="small muted">ไม่มีรายการที่ต้องชำระ</p>}</section>
 <details className="panel" open><summary className="plan-summary-trigger">รายการล่าสุดในเดือนนี้</summary>{model.recent.map(e=><div className="overview-row" key={e.id}><div><strong>{e.title}</strong><p className="small muted">{dateLabel(e.date)} · {latest(e)}{e.treatment==='cardPurchase'?' · ซื้อผ่านบัตร':''}</p></div><strong className={e.type==='income'?'income-text':'expense-text'}>{e.type==='income'?'+':'−'}{money(e.amountMinor)}</strong></div>)}{!model.recent.length&&<p className="small muted">ยังไม่มีรายการจริง</p>}<Link className="button wide" to="/transactions">เปิดรายการรับจ่าย</Link></details></div>
 {futureMonths.length>0&&<section className="panel"><div className="panel-head"><h2>ภาระรายเดือนข้างหน้า</h2><Link className="button compact" to="/transactions?tab=debt">หนี้และผ่อน</Link></div>{futureMonths.map(row=><div className="overview-row" key={row.month}><div><strong>{monthLabel(row.month)}</strong><p className="small muted">กำหนดจ่าย {money(row.scheduledOut)} · งบทั่วไปเหลือ {money(row.living)}</p></div><strong className={row.remaining<0?'expense-text':''}>{money(row.remaining)}</strong></div>)}</section>}
 {model.milestones.length>0&&<section className="panel"><div className="panel-head"><h2>กำหนดผ่อนครบ</h2><Link className="button compact" to="/transactions?tab=debt">ดูแผน</Link></div>{model.milestones.map(({plan,open})=><div className="overview-row" key={plan.id}><Target size={19}/><div><strong>{plan.name}</strong><p className="small muted">{open.length} งวดค้าง</p></div><strong>{dateLabel(open.at(-1)!.date)}</strong></div>)}</section>}
 <section className="panel"><div className="panel-head"><div><h2>คาดการณ์เงินเหลือ {horizon} เดือน</h2><p className="small muted">เลือกเดือนเพื่อดูรายละเอียดรายรับและรายจ่าย</p></div><button type="button" className="button compact" onClick={()=>{setHorizon(horizon===6?12:6);setFocus(current)}}>{horizon===6?'ดู 12 เดือน':'ดู 6 เดือน'}</button></div>
 <div className="forecast-chart" role="group" aria-label="คาดการณ์เงินเหลือรายเดือน">{model.rows.map(r=>{const max=Math.max(1,...model.rows.map(v=>Math.abs(v.remaining)));return <button type="button" className={'forecast-bar '+(r.month===selected.month?'active':'')} key={r.month} onClick={()=>setFocus(r.month)} aria-pressed={r.month===selected.month} aria-label={monthLabel(r.month)+' '+money(r.remaining)} title={monthLabel(r.month)+' · '+money(r.remaining)}><span className="bar-track"><span style={{height:Math.max(2,Math.abs(r.remaining)/max*48)+'%',background:r.remaining<0?'var(--expense)':'var(--primary)',top:r.remaining<0?'50%':undefined,bottom:r.remaining>=0?'50%':undefined}}/></span><span className="small">{r.month.slice(5)}/{r.month.slice(2,4)}</span></button>})}</div>
 <p className="small muted forecast-guide">เลื่อนแนวนอนหรือใช้ Tab เพื่อดูเดือนถัดไป</p>
 <div className="forecast-detail"><h3>{monthLabel(selected.month)} · {money(selected.remaining)}</h3>{!selected.assumptionsKnown&&<p className="small muted">ยังไม่ได้ตั้งประมาณการเดือนนี้ ยอดนี้จึงไม่รวมรายได้และงบที่ยังไม่ระบุ</p>}<dl className="summary-list">{[['รายรับจริง',selected.actualIncome],['รอรับตามแผน',selected.expectedIncome],['เงินออกจริง',selected.actualOut],['กำหนดจ่ายคาดการณ์',selected.scheduledOut],['งบทั่วไปที่เหลือ',selected.living],['เงินกู้ที่ได้รับ (แยกจากรายได้)',selected.financing]].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{money(Number(value))}</dd></div>)}</dl>{runningRows[model.rows.indexOf(selected)]!==null&&<p>เงินสดสะสมคาดการณ์ {money(runningRows[model.rows.indexOf(selected)]!)}</p>}
 {base.openingCashMinor!==null&&previous.length>0&&!loadOpening&&<button className="button compact" disabled={previous.length>12} onClick={()=>setLoadOpening(true)}>โหลด {previous.length>12?'มากกว่า 12':previous.length} เดือนเพื่อคำนวณเงินสดสะสม</button>}{base.openingCashMinor!==null&&previous.length>12&&<p className="small muted">ยอดตั้งต้นเก่ากว่า 12 เดือน ไม่คำนวณเงินสดสะสมโดยไม่มีข้อมูลครบ ให้ตั้งยอดต้นเดือนใหม่</p>}
 <details><summary className="plan-summary-trigger">รายการรอรับ / จ่าย ({selected.due.length})</summary>{selected.due.map(s=><div className="overview-row" key={s.event.id+String(s.deferred)}><div>{s.event.name}<p className="small muted">{s.deferred?'คาดว่าเลื่อนไปตามแผนชำระบัตร':dateLabel(s.event.due)}</p></div><strong>{money(s.amount)}</strong></div>)}</details></div></section>
 <Link className="button wide" to="/reports">เปิดรายงาน<ArrowRight size={17}/></Link>
 </>}
 </>
}
