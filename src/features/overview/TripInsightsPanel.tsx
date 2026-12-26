import type { PlanningData,Occurrence } from '../planning/domain'
import { planDebtSummary } from '../planning/allocation'
type DebtData={planning?:PlanningData|null;events?:Map<string,Occurrence>}
import { useState,useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SearchSelect } from '../../components/SearchSelect'
import { money } from '../../lib/money'
import { dateLabel } from '../../lib/dates'
import { dataError } from '../../lib/errors'
import { compareTripsByStartDate,tripLabel } from '../settings/schema'
import type { Workspace } from '../settings/schema'
import type { Entry } from '../transactions/domain'
import { loadTripEntries,tripTransactionsKey } from '../transactions/repository'
import { tripSummary } from './tripInsights'
type Period={start:string;end:string}
export function TripInsights({planning,events,uid,period,entries,workspace,today}:DebtData&{uid:string;period:Period;entries:Entry[]|null;workspace:Workspace;today:string}){
 const [trip,setTrip]=useState('')
 const [useReportPeriod,setUseReportPeriod]=useState(false)
 const allDates=!!trip&&!useReportPeriod
 const history=useQuery({
  queryKey:tripTransactionsKey(uid,trip),
  queryFn:({signal})=>loadTripEntries(uid,trip,signal),
  enabled:allDates,
 })
 const rows=allDates?(history.isSuccess?history.data:null):entries
 const scope=allDates?'ทุกวันที่ของทริป':dateLabel(period.start)+' – '+dateLabel(period.end)
 function chooseTrip(value:string){
  if(value===trip)return
  setTrip(value)
  setUseReportPeriod(false)
 }
 return <section className="panel trip-insights">
 <div className="panel-head"><div><h2>สรุปรายจ่ายตามทริป</h2><p className="small muted">รายจ่ายโดยตรง ไม่รวมยอดชำระที่เชื่อมแผน</p></div></div>
 <SearchSelect label="เลือกทริป" value={trip} options={[{value:'',label:'ทุกทริปในช่วงรายงาน'},...workspace.trips.items.toSorted(compareTripsByStartDate).map(t=>({value:t.id,label:tripLabel(t),search:t.startDate??''}))]} onChange={chooseTrip}/>
 {trip&&<label className="small"><input type="checkbox" checked={useReportPeriod} onChange={event=>setUseReportPeriod(event.target.checked)}/> ใช้ช่วงวันที่ของรายงาน</label>}
 <p className="small muted">{scope}</p>
 {allDates&&history.isError?<div role="alert"><p className="error-text">{dataError(history.error)}</p><button type="button" className="button compact" disabled={history.isFetching} onClick={()=>void history.refetch()}>ลองโหลดรายจ่ายทริปอีกครั้ง</button></div>
 :rows?<TripBreakdown planning={planning} events={events} key={JSON.stringify([trip,scope])} entries={rows} trip={trip} workspace={workspace} today={today} allDates={allDates}/>
 :allDates&&<p className="small muted" role="status">กำลังโหลดรายจ่ายทริป…</p>}
 </section>
}
function TripBreakdown({planning,events,entries,trip,workspace,today,allDates}:DebtData&{entries:Entry[];trip:string;workspace:Workspace;today:string;allDates:boolean}){
 const [shown,setShown]=useState(50)
 const summary=useMemo(()=>tripSummary(entries,trip,today),[entries,trip,today])
 return <>
 {!summary.entries.length?<p className="small muted">{allDates?'ยังไม่มีรายจ่ายโดยตรงของทริปนี้':trip?'ไม่พบรายจ่ายของทริปในช่วงนี้ ลองยกเลิกการใช้ช่วงวันที่ของรายงาน':'ไม่พบรายจ่ายที่ระบุทริปในช่วงนี้ เลือกทริปเพื่อดูรายจ่ายทุกวันที่ของทริป'}</p>:<>
 <div className="trip-total"><p className="small muted">ค่าใช้จ่ายที่เกิดขึ้นแล้ว</p><strong className="report-total">{money(summary.consumption)}</strong></div>
 <dl className="trip-facts">{[['เงินสดออกจริง',summary.cashOut],['บัตรเต็มจำนวน',summary.cardPurchases],['ซื้อแบบผ่อน',summary.installmentPurchases]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{money(Number(value))}</dd></div>)}</dl>
 {events&&planning&&summary.installmentPurchases>0&&<div className="trip-debts"><h3>ภาระผ่อนจากรายการที่เลือก</h3><p className="small muted">คงเหลือวันนี้ รวมดอกเบี้ยและค่าธรรมเนียมตามตาราง ไม่บวกซ้ำในยอดทริป</p>
 {summary.entries.filter(e=>e.treatment==='installmentPurchase').map(e=>{
   const plan=planning.plans.find(p=>p.id===e.originPlanId)
   if(!plan)return <p key={e.id}>{e.title} · ไม่พบแผน</p>
   const debt=planDebtSummary(plan,events)
   return <div className="budget-detail" key={e.id}><span>{e.title} · {debt.nextDue?'งวดถัดไป '+dateLabel(debt.nextDue):'ไม่มีงวดถัดไป'}</span><strong>{money(debt.remainingScheduled)}</strong></div>
 })}</div>}
 <dl className="summary-list"><div><dt>รอจ่าย</dt><dd>{money(summary.pendingExpense)}</dd></div></dl>
 <p className="small muted trip-count">{summary.entries.length} รายการ (รวมรอจ่าย)</p>
 <h3 className="report-subtitle">ค่าใช้จ่ายตามหมวดหมู่</h3>{[...summary.categories].sort((a,b)=>b[1]-a[1]).map(([id,amount])=>{const cat=workspace.categories.items.find(c=>c.id===id);return <div className="category-breakdown" key={id}><span>{cat?.icon} {cat?.name??id}</span><strong>{money(amount)}</strong><progress style={{color:cat?.color}} max={summary.consumption||1} value={amount}/></div>})}{!summary.categories.size&&<p className="small muted">ยังไม่มีค่าใช้จ่ายที่เกิดขึ้นแล้วในช่วงนี้</p>}
 <details className="subsection"><summary>ดูรายละเอียดรายการ</summary><div className="schedule-scroll" role="region" aria-label="รายจ่ายทริป" tabIndex={0}><table><thead><tr><th>วันที่ / รายการ</th><th>สถานะ</th><th>ยอด</th></tr></thead><tbody>{summary.entries.slice(0,shown).map(e=><tr key={e.id}><td>{e.title}<p className="small muted">{dateLabel(e.date)} · {workspace.trips.items.find(t=>t.id===e.tripId)?.name}</p></td><td>{e.status==='pending'?'รอจ่าย':e.treatment==='cardPurchase'?'ซื้อผ่านบัตร':e.treatment==='installmentPurchase'?'ผ่อนสินค้า':'จ่ายแล้ว'}</td><td>{money(e.amountMinor)}</td></tr>)}</tbody></table></div>{shown<summary.entries.length&&<button type="button" className="button compact" onClick={()=>setShown(v=>v+50)}>แสดงเพิ่ม</button>}</details></>}
 {summary.excluded>0&&<p className="small muted">ไม่รวม {summary.excluded} รายการที่เชื่อมแผน เพื่อไม่ให้ยอดซ้ำ</p>}
 </>
}
