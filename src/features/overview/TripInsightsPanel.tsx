import { useState,useMemo } from 'react'
import { SearchSelect } from '../../components/SearchSelect'
import { money } from '../../lib/money'
import { dateLabel } from '../../lib/dates'
import { tripLabel } from '../settings/schema'
import type { Workspace } from '../settings/schema'
import type { Entry } from '../transactions/domain'
import { tripSummary } from './tripInsights'
export function TripInsights({entries,workspace,today}:{entries:Entry[];workspace:Workspace;today:string}){
 const [trip,setTrip]=useState(''),[shown,setShown]=useState(50)
 const summary=useMemo(()=>tripSummary(entries,trip,today),[entries,trip,today])
 return <section className="panel trip-insights"><div className="panel-head"><div><h2>สรุปรายจ่ายตามทริป</h2><p className="small muted">เฉพาะช่วงวันที่ของรายงาน · รายจ่ายโดยตรง ไม่รวมยอดชำระที่เชื่อมแผน</p></div></div>
 <SearchSelect label="เลือกทริป" value={trip} options={[{value:'',label:'ทุกทริป'},...workspace.trips.items.map(t=>({value:t.id,label:tripLabel(t),search:t.startDate??''}))]} onChange={value=>{setTrip(value);setShown(50)}}/>
 {!summary.entries.length?<p className="small muted">ไม่พบรายจ่ายของทริปในช่วงนี้ ลองเปลี่ยนช่วงวันที่</p>:<>
 <div className="trip-total"><p className="small muted">ค่าใช้จ่ายที่เกิดขึ้นแล้ว</p><strong className="report-total">{money(summary.consumption)}</strong></div>
 <dl className="trip-facts">{[['เงินสดออกจริง',summary.cashOut],['ซื้อผ่านบัตร',summary.cardPurchases]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{money(Number(value))}</dd></div>)}</dl>
 <dl className="summary-list"><div><dt>รอจ่าย</dt><dd>{money(summary.pendingExpense)}</dd></div></dl>
 <p className="small muted trip-count">{summary.entries.length} รายการในช่วงที่เลือก (รวมรอจ่าย)</p>
 <h3 className="report-subtitle">ค่าใช้จ่ายตามหมวดหมู่</h3>{[...summary.categories].sort((a,b)=>b[1]-a[1]).map(([id,amount])=>{const cat=workspace.categories.items.find(c=>c.id===id);return <div className="category-breakdown" key={id}><span>{cat?.icon} {cat?.name??id}</span><strong>{money(amount)}</strong><progress style={{color:cat?.color}} max={summary.consumption||1} value={amount}/></div>})}{!summary.categories.size&&<p className="small muted">ยังไม่มีค่าใช้จ่ายที่เกิดขึ้นแล้วในช่วงนี้</p>}
 <details className="subsection"><summary>ดูรายละเอียดรายการ</summary><div className="schedule-scroll" role="region" aria-label="รายจ่ายทริป" tabIndex={0}><table><thead><tr><th>วันที่ / รายการ</th><th>สถานะ</th><th>ยอด</th></tr></thead><tbody>{summary.entries.slice(0,shown).map(e=><tr key={e.id}><td>{e.title}<p className="small muted">{dateLabel(e.date)} · {workspace.trips.items.find(t=>t.id===e.tripId)?.name}</p></td><td>{e.status==='pending'?'รอจ่าย':e.treatment==='cardPurchase'?'ซื้อผ่านบัตร':'จ่ายแล้ว'}</td><td>{money(e.amountMinor)}</td></tr>)}</tbody></table></div>{shown<summary.entries.length&&<button type="button" className="button compact" onClick={()=>setShown(v=>v+50)}>แสดงเพิ่ม</button>}</details></>}
 {summary.excluded>0&&<p className="small muted">ไม่รวม {summary.excluded} รายการที่เชื่อมแผน เพื่อไม่ให้ยอดซ้ำ</p>}
 </section>
}