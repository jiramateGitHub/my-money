import { useState,useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays,Plus,ArrowRight } from 'lucide-react'
import { bangkokToday,dateLabel,shiftMonth } from '../../lib/dates'
import { money } from '../../lib/money'
import { sortEntries, sumMinor } from '../transactions/domain'
import { buildOccurrences,dueFor,forecastPreview,mergeEntries } from '../planning/domain'
import type { Workspace } from '../settings/schema'
import { useFinancialData } from './useFinancialData'
import { LoadState,RefreshAction } from './OverviewUI'
import { dashboardMetrics } from './metrics'
import type { Entry } from '../transactions/domain'

function openingMonths(start:string,current:string){const months:string[]=[];for(let m=start;m<current&&months.length<121;m=shiftMonth(m,1))months.push(m);return months}
export default function DashboardPage({uid,workspace}:{uid:string;workspace:Workspace}){
 const today=bangkokToday(),current=today.slice(0,7)
 const horizon=1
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
  const recent=sortEntries(data.entries.filter(e=>e.month===current&&!e.deletedAt&&e.status==='settled'&&e.date<=today)).slice(0,5)
  return {model:{rows,due,recent},error:null}
  }catch(error){return {model:null,error}}
 },[data.complete,data.planning,data.entries,workspace,today,horizon,current])
 const model=calculated.model
 const now=model?.rows[0]
 const base=workspace.finance
 const canRun=base.openingCashMinor!==null&&base.openingMonth<=current&&(!previous.length||openingEnabled)&&data.complete
  const metrics=model&&data.planning?dashboardMetrics({today,finance:workspace.finance,entries:mergeEntries(data.planning.entries,data.entries),openingEntries:data.entries,events:buildOccurrences(data.planning,workspace,today),planning:data.planning,openingLoaded:canRun||workspace.finance.openingCashMinor===null}):null
  const budget=now?.budgetLimit??0
 const budgetLines=now?[...now.budgets.map(b=>({...b,name:workspace.categories.items.find(c=>c.id===b.id)?.name??b.id})),{...now.otherBudget,id:'unallocated',name:'ส่วนไม่แยกหมวด'}]:[]
 const visibleBudgets=budgetLines.filter(b=>b.limit||b.used)
 const overdue=model?.due.filter(event=>event.due<today)??[]
 const overBudget=now&&budget>0&&now.budgetUsed>budget
 const remainingLabel=now?.budgets.length?'งบที่เหลือในแต่ละหมวดรวมกัน':'งบเหลือ'
 const latest=(e:Entry)=>workspace.categories.items.find(c=>c.id===e.categoryId)?.name??e.categoryId
 return <>
 <header className="page-heading dashboard-heading">
   <div><h1>ภาพรวมการเงิน</h1><p>{dateLabel(today)}</p></div>
   <div className="dashboard-tools">
     <RefreshAction updatedAt={model?data.updatedAt:0} fetching={data.fetching} refresh={data.refresh}/>
     <div className="heading-actions">
       <Link className="button" to="/transactions?paylater=1">อัปเดต Pay Later</Link>
       <Link className="button" to="/transactions?add=income"><Plus size={17}/>รายรับ</Link>
       <Link className="button primary" to="/transactions?add=expense"><Plus size={17}/>รายจ่าย</Link>
     </div>
   </div>
 </header>
 {!model||!now||!metrics?<LoadState error={calculated.error??data.error} loaded={data.loaded} total={months.length} refresh={data.refresh} fetching={data.fetching}/>:<>
 <section className="forecast-hero">
   <div>
     <h2>{metrics.spendableLabel}</h2>
     <strong className="forecast-value">{money(metrics.spendable)}</strong>
     {metrics.spendable<0&&<strong>{metrics.cashBaseKnown?'เงินไม่พอสำหรับภาระและงบที่เหลือ':'คาดว่าจะติดลบสิ้นเดือน'}</strong>}
     <p>{metrics.cashBaseKnown
       ?'หักภาระที่ยังต้องจ่ายและงบที่เหลือแล้ว'
       :'รวมรายรับที่ยังไม่ได้รับ ยังไม่รวมยอดเงินต้นเดือน'}</p>
     <p>
       {metrics.cashBaseLabel} {metrics.cashBase===null?'ยังไม่ทราบ':money(metrics.cashBase)}
       {base.openingCashMinor===null&&<> · <Link to="/settings?edit=opening">ตั้งยอดต้นเดือน</Link></>}
     </p>
   </div>
   <div className="hero-facts">
     <div><span>รายรับจริงเดือนนี้</span><strong>{money(metrics.actualIncome)}</strong></div>
     <div><span>เงินออกจริงเดือนนี้</span><strong>{money(metrics.actualOut)}</strong></div>
     <div><span>รายรับที่ยังไม่ได้รับ</span><strong>{money(metrics.forecastIncome)}</strong></div>
     <div><span>ภาระที่ยังต้องจ่าย</span><strong>{money(metrics.committed)}</strong></div>
   </div>
 </section>
 {base.openingCashMinor!==null&&previous.length>0&&!loadOpening&&(
   previous.length>12
     ?<Link className="button compact" to="/settings?edit=opening">ตั้งยอดต้นเดือนใหม่เพื่อดูเงินสดจริง</Link>
     :<button className="button compact" onClick={()=>setLoadOpening(true)}>โหลดยอดย้อนหลัง {previous.length} เดือน</button>
 )}
 <section className="panel budget-panel">
   <div className="panel-head">
     <div>
       <h2>งบใช้จ่ายทั่วไป</h2>
       <p className="small muted">{budget||now.budgetUsed?'รวมเงินสด โอน เดบิต และยอดรอจ่ายทั่วไป ยกเว้นแผนแยก':'ยังไม่ได้ตั้งงบ'}</p>
     </div>
     <Link className="button compact" to="/settings?edit=budget">ตั้งงบ</Link>
   </div>
   {(budget>0||now.budgetUsed>0)&&<div className="budget-head">
     <strong>{budget?remainingLabel+' '+money(now.living):'ยังไม่ได้ตั้งงบ'}</strong>
     <span className="small muted">ใช้ไป {money(now.budgetUsed)}{budget>0?' จาก '+money(budget):''}</span>
   </div>}
   {overBudget&&<strong className="expense-text">เกินงบรวม {money(now.budgetUsed-budget)}</strong>}
   {budget>0&&<progress className="budget-progress" aria-label="งบใช้จ่ายทั่วไปที่ใช้ไป" max={budget} value={Math.min(budget,now.budgetUsed)}/>}
   {visibleBudgets.length>0&&<details>
     <summary className="plan-summary-trigger">งบแยกตามหมวด</summary>
     {visibleBudgets.map(b=><div className="budget-detail" key={b.id}>
       <span>{b.name}</span>
       <strong className={budget>0&&b.used>b.limit?'expense-text':''}>
         {money(b.used)} / {money(b.limit)}
         {budget>0&&b.used>b.limit&&<> · เกิน {money(b.used-b.limit)}</>}
       </strong>
       <progress aria-label={b.name} max={b.limit||1} value={Math.min(b.used,b.limit)}/>
     </div>)}
   </details>}
 </section>
 <div className="overview-grid">
 <section className="panel">
   <div className="panel-head">
     <h2>รอชำระเดือนนี้ · {model.due.length} รายการ</h2>
     <Link className="button compact" to="/transactions?tab=due">รอชำระ<ArrowRight size={15}/></Link>
   </div>
   {overdue.length>0&&<p className="expense-text"><strong>เกินกำหนด {overdue.length} รายการ รวม {money(sumMinor(overdue.map(event=>event.cashRemaining)))}</strong></p>}
   {model.due.length?model.due.slice(0,5).map(e=><Link className="overview-row" key={e.id} to="/transactions?tab=due" state={{dueId:e.id}}>
     <CalendarDays size={19}/>
     <div>
       <strong>{e.name}</strong>
       <p className="small muted">{dateLabel(e.due)}{e.due<today&&<strong className="expense-text"> · เกินกำหนด</strong>}{e.paid>0&&<> · จ่ายแล้ว {money(e.paid)}</>}</p>
     </div>
     <strong>{money(e.cashRemaining)}</strong>
   </Link>):<p className="small muted">ไม่มีรายการที่ต้องชำระ</p>}
 </section>
 <details className="panel" open><summary className="plan-summary-trigger">รายการล่าสุดในเดือนนี้</summary>{model.recent.map(e=><div className="overview-row" key={e.id}><div><strong>{e.title}</strong><p className="small muted">{dateLabel(e.date)} · {latest(e)}{e.treatment==='cardPurchase'?' · ซื้อผ่านบัตร':e.treatment==='installmentPurchase'?' · ราคาซื้อแบบผ่อน':e.treatment==='loanProceeds'?' · เงินกู้':''}</p></div><strong className={e.type==='income'?'income-text':e.treatment==='ordinary'?'expense-text':'muted'}>{e.type==='income'?'+':e.treatment==='ordinary'?'−':''}{money(e.amountMinor)}</strong></div>)}{!model.recent.length&&<p className="small muted">เดือนนี้ยังไม่มีรายการที่สำเร็จ เพิ่มรายการได้ที่หน้ารายการรับจ่าย</p>}<div className="heading-actions"><Link className="button" to="/transactions">เปิดรายการรับจ่าย</Link><Link className="button" to="/transactions?view=calendar"><CalendarDays size={17}/>ดูปฏิทิน</Link></div></details></div>
 <div className="heading-actions"><Link className="button" to="/planning">คาดการณ์เดือนถัดไป</Link><Link className="button" to="/reports">วิเคราะห์รายจ่ายและทริป<ArrowRight size={17}/></Link></div>
 </>}
 </>
}
