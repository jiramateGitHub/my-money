import { useState,useMemo } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { Download,ChevronLeft,ChevronRight } from 'lucide-react'
import { bangkokToday,dateAt,dateLabel,monthLabel,shiftMonth,yearRange } from '../../lib/dates'
import { money } from '../../lib/money'
import { dataError } from '../../lib/errors'
import { queryClient } from '../../lib/queryClient'
import { DatePicker } from '../../components/DatePicker'
import { YearPicker } from '../../components/YearPicker'
import { cashTotals,monthsInRange,sortEntries } from '../transactions/domain'
import { downloadTransactionsCsv } from '../data/files'
import { tripTransactionsScope } from '../transactions/repository'
import { buildOccurrences } from '../planning/domain'
import type { Workspace } from '../settings/schema'
import { useFinancialData } from './useFinancialData'
import { TripInsights } from './TripInsightsPanel'
import { reportModel } from './report'
import { CashSummary,LoadState,RefreshAction,MetricsPanel } from './OverviewUI'
const rangeOf=(month:string)=>({start:month+'-01',end:dateAt(month,31)})
const periodModes=[['month','รายเดือน'],['year','ทั้งปี'],['custom','กำหนดช่วง']] as const
type PeriodMode=typeof periodModes[number][0]
export default function ReportsPage({uid,workspace}:{uid:string;workspace:Workspace}){
 const today=bangkokToday(),current=today.slice(0,7),currentYear=today.slice(0,4),previousMonth=shiftMonth(current,-1)
 const [view,setView]=useState('ค่าใช้จ่าย')
 const [mode,setMode]=useState<PeriodMode>('month')
 const [month,setMonth]=useState(current)
 const [period,setPeriod]=useState(()=>rangeOf(current))
 const [draft,setDraft]=useState(period)
 const [issue,setIssue]=useState('')
 const [csvError,setCsvError]=useState('')
 const months=useMemo(()=>monthsInRange(period.start,period.end),[period])
 const data=useFinancialData(uid,months)
 const tripScope=tripTransactionsScope(uid)
 const tripFetching=useIsFetching({queryKey:tripScope})>0
 function refresh(){
  data.refresh()
  void queryClient.refetchQueries({queryKey:tripScope,type:'active'})
 }
 const computed=useMemo(()=>{
  try{
   if(!data.complete||!data.planning)return {model:null,error:null}
   const events=buildOccurrences(data.planning,workspace,today,[months.at(-1)!,shiftMonth(current,12)].sort().at(-1))
   return {events,model:reportModel(data.entries,data.planning,events,period.start,period.end,today),error:null}
  }catch(error){return {model:null,error}}
 },[data.complete,data.planning,data.entries,workspace,today,current,months,period])
 const model=computed.model
 function chooseMonth(next:string){setMonth(next);setPeriod(rangeOf(next))}
 function chooseYear(year:string){setPeriod(yearRange(year))}
 function chooseMode(next:PeriodMode){
  if(next===mode)return
  if(next==='month')chooseMonth(month)
  if(next==='year')chooseYear(period.start.slice(0,4))
  if(next==='custom')setDraft(period)
  setMode(next);setIssue('')
 }
 function compareMonths(){
  const range={start:previousMonth+'-01',end:dateAt(current,31)}
  setPeriod(range);setDraft(range);setMode('custom');setIssue('')
 }
 function apply(){try{if(monthsInRange(draft.start,draft.end).length>12)throw Error('เลือกช่วงไม่เกิน 12 เดือนต่อครั้ง');setPeriod({...draft});setIssue('')}catch(e){setIssue(dataError(e))}}
 const filtered=data.entries.filter(e=>!e.deletedAt&&e.date>=period.start&&e.date<=period.end)
 const monthly=months.map(month=>({month,...cashTotals(filtered.filter(e=>e.month===month),today)}))
 function download(){setCsvError(downloadTransactionsCsv(sortEntries(filtered),workspace,period.start+'_'+period.end))}
 const cat=(id:string)=>workspace.categories.items.find(c=>c.id===id)
 const groups=(values:Map<string,number>)=>[...values.entries()].sort((a,b)=>b[1]-a[1]).map(([id,amount])=>({id,amount,name:cat(id)?.name??id,icon:cat(id)?.icon,color:cat(id)?.color??'var(--primary)'}))
 const categories=model?groups(model.categories):[]
 const showDistribution=categories.length>1&&!!model&&model.consumption>0
 const last=monthly.at(-1),prior=monthly.at(-2)
 return <>
 <header className="page-heading section-banner reports-heading"><div><h1>รายงานการเงิน</h1><p>กระแสเงินสด ค่าใช้จ่าย และยอดชำระตามแผน</p></div><button className="button" disabled={!model||!filtered.length||data.fetching} title="ส่งออกรายการรับจ่ายทั้งหมดในช่วงที่เลือก" onClick={download}><Download size={17}/>CSV</button></header>
 {csvError&&<p role="alert" className="error-text">{csvError}</p>}
 <div className="report-switch" role="group" aria-label="เลือกรายงาน">{['ค่าใช้จ่าย','กระแสเงินสด','ทริป','หนี้และบัตร'].map(name=><button type="button" key={name} aria-pressed={view===name} onClick={()=>setView(name)}>{name}</button>)}</div>
 <section className="panel ledger-filter-panel report-period-panel">
 <div className="period-presets" role="group" aria-label="ช่วงเวลารายงาน">
  {periodModes.map(([value,label])=><button type="button" className="button compact" key={value} aria-pressed={mode===value} onClick={()=>chooseMode(value)}>{label}</button>)}
 </div>
 {mode==='month'&&<div className="report-period-options">
  <div className="month-navigation"><button type="button" className="icon-button" aria-label="เดือนก่อนหน้า" disabled={month==='1900-01'} onClick={()=>chooseMonth(shiftMonth(month,-1))}><ChevronLeft size={19}/></button><DatePicker label="เดือน" mode="month" value={month} onChange={chooseMonth}/><button type="button" className="icon-button" aria-label="เดือนถัดไป" disabled={month==='9999-12'} onClick={()=>chooseMonth(shiftMonth(month,1))}><ChevronRight size={19}/></button></div>
  <div className="period-presets"><button type="button" className="button compact" aria-pressed={month===current} onClick={()=>chooseMonth(current)}>เดือนนี้</button><button type="button" className="button compact" aria-pressed={month===previousMonth} onClick={()=>chooseMonth(previousMonth)}>เดือนก่อน</button></div>
 </div>}
 {mode==='year'&&<div className="report-period-options"><YearPicker value={period.start.slice(0,4)} onChange={chooseYear}/><div className="period-presets"><button type="button" className="button compact" aria-pressed={period.start.slice(0,4)===currentYear} onClick={()=>chooseYear(currentYear)}>ปีนี้</button><button type="button" className="button compact" aria-pressed={Number(period.start.slice(0,4))===Number(currentYear)-1} onClick={()=>chooseYear(String(Number(currentYear)-1))}>ปีก่อน</button></div></div>}
 {mode==='custom'&&<div className="custom-range"><DatePicker label="ตั้งแต่" value={draft.start} onChange={start=>setDraft(old=>({...old,start}))}/><DatePicker label="ถึง" value={draft.end} onChange={end=>setDraft(old=>({...old,end}))}/><button className="button primary" onClick={apply}>ใช้ช่วงนี้</button>{issue&&<p className="error-text" role="alert">{issue}</p>}</div>}
 <div className="filter-footer"><p className="small muted">{dateLabel(period.start)} – {dateLabel(period.end)}</p><RefreshAction updatedAt={model?data.updatedAt:0} fetching={data.fetching||tripFetching} refresh={refresh}/><button type="button" className="button ghost compact" onClick={compareMonths}>เปรียบเทียบ 2 เดือน</button></div></section>
 {!model?<LoadState error={computed.error??data.error} loaded={data.loaded} total={months.length} refresh={data.refresh} fetching={data.fetching}/>:<>
 {view==='กระแสเงินสด'&&!filtered.length&&<p className="notice" role="status">ไม่มีรายการรับจ่ายในช่วงนี้ ลองเลือกเดือนหรือช่วงวันที่อื่น</p>}
 {view==='กระแสเงินสด'&&<CashSummary earned={model.actualEarned} out={model.cashOut} net={model.net}/>}
 {view==='ค่าใช้จ่าย'&&<section className="panel report-pending"><span>รอรับ <strong>{money(model.pendingIncome)}</strong></span><span>รอจ่าย <strong>{money(model.pendingExpense)}</strong></span><span>ซื้อผ่านบัตร <strong>{money(model.cardPurchases)}</strong></span><span>ซื้อแบบผ่อน <strong>{money(model.installmentPurchases)}</strong></span></section>}
 </>}
 {model&&<>
 {view==='ค่าใช้จ่าย'&&<section className="panel">
   <div className="panel-head">
     <div>
       <h2>ค่าใช้จ่ายตามหมวดหมู่</h2>
       <p className="small muted">รวมส่วนที่จำแนกได้ ไม่รวมเงินต้นและยอดที่ไม่ทราบ</p>
     </div>
   </div>
   <div className="spending-total">
     {showDistribution&&<SpendingRing categories={categories} total={model.consumption}/>}
     <div>
       <p className="small muted">รวมค่าใช้จ่าย</p>
       <strong className="report-total">{money(model.consumption)}</strong>
       <p className="small muted">ซื้อบัตรนับเมื่อซื้อ ไม่คิดซ้ำเมื่อจ่ายใบแจ้งยอด</p>
     </div>
   </div>
   {categories.map(g=><div className="category-breakdown" key={g.id}>
     <span><span aria-hidden="true">{g.icon}</span> {g.name}
       {showDistribution&&<span className="small muted"> · {(g.amount/model.consumption).toLocaleString('th-TH',{style:'percent',maximumFractionDigits:1})}</span>}
     </span>
     <strong>{money(g.amount)}</strong>
     {showDistribution&&<progress aria-label={g.name} style={{color:g.color}} max={model.consumption} value={g.amount}/>}
   </div>)}
   {!categories.length&&<p className="small muted">ยังไม่มีค่าใช้จ่ายที่จำแนกได้ในช่วงนี้ ลองเลือกช่วงวันที่อื่น</p>}
 </section>}
 {view==='กระแสเงินสด'&&<section className="panel"><h2>กระแสเงินสดรายเดือน</h2><p className="small muted table-scroll-hint">เลื่อนแนวนอนหากเห็นยอดไม่ครบ</p><div className="schedule-scroll report-table" tabIndex={0} role="region" aria-label="กระแสเงินสดรายเดือน"><table aria-label="กระแสเงินสดรายเดือน"><thead><tr><th scope="col">เดือน</th><th scope="col">เงินเข้า</th><th scope="col">เงินออก</th><th scope="col">สุทธิ</th></tr></thead><tbody>{monthly.map(m=><tr key={m.month}><td>{monthLabel(m.month)}</td><td>{money(m.cashIn)}</td><td>{money(m.cashOut)}</td><td className={m.cashIn<m.cashOut?'expense-text':'income-text'}>{money(m.cashIn-m.cashOut)}</td></tr>)}</tbody>{mode==='year'&&<tfoot><tr><th scope="row">รวมทั้งปี</th><td>{money(model.cashIn)}</td><td>{money(model.cashOut)}</td><td className={model.net<0?'expense-text':'income-text'}>{money(model.net)}</td></tr></tfoot>}</table></div>
 {last&&prior&&<div className="report-comparison"><h3>เทียบ {monthLabel(last.month)} กับ {monthLabel(prior.month)}</h3><p className="small muted">ตามช่วงวันที่ที่เลือก (เดือนที่ไม่เต็มเดือนอาจเทียบกันไม่ได้)</p><dl className="summary-list">{[['รายรับจริง',last.actualEarned-prior.actualEarned],['เงินออกจริง',last.cashOut-prior.cashOut],['เงินสดสุทธิ',last.cashIn-last.cashOut-prior.cashIn+prior.cashOut]].map(([label,v])=><div key={label}><dt>{label}</dt><dd>{Number(v)>0?'+':''}{money(Number(v))}</dd></div>)}</dl></div>}</section>}
 </>}
 {view==='ทริป'&&<TripInsights planning={data.planning} events={computed.events} uid={uid} period={period} entries={data.complete?filtered:null} workspace={workspace} today={today}/>}
 {model&&view==='หนี้และบัตร'&&<>
 <details open className="panel"><summary className="plan-summary-trigger">รายละเอียดกระแสเงินสด หนี้ และบัตร</summary><div className="report-detail-grid">{[['เงินกู้ที่ได้รับ',model.financing],['เงินสดชำระหนี้ / บัตร',model.debtCash],['เงินต้นที่แยกได้',model.parts.principal],['ดอกเบี้ยที่แยกได้',model.parts.interest],['ค่าธรรมเนียมที่แยกได้',model.parts.fees],['ดอกเบี้ย/ค่าธรรมเนียมรวมที่ยังแยกไม่ได้',model.parts.combined],['ยอดชำระที่จำแนกไม่ได้',model.parts.unknown],['ยอดซื้ออื่นที่รับรู้จากใบแจ้งยอด',model.unrecordedPurchases],['ซื้อแบบผ่อน',model.installmentPurchases]].map(([label,v])=><div key={label}><span className="small muted">{label}</span><strong>{money(Number(v))}</strong></div>)}</div><p className="small muted">จัดสรรจากประวัติชำระสะสมตามวันที่และ ID ยอดยกมาไม่ใช่เงินออกจริง ส่วนที่ไม่ทราบไม่นับเป็นดอกเบี้ยโดยอัตโนมัติ ยอดบิล Pay Later เป็นภาระรวม ไม่สร้างหมวดซื้อปลอม</p><h3 className="report-subtitle">ภาระคงเหลือ ณ วันนี้ (ทุกช่วงเดือน)</h3><dl className="summary-list">{[['งวดผ่อน / เงินดาวน์ที่จ่ายแยก',model.obligations.installments],['ใบแจ้งยอดที่ยืนยันแล้ว',model.obligations.statements],['ยอดซื้อรอใบแจ้งยอด',model.obligations.estimates],['ยอดบิล Pay Later',model.obligations.paylater]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{money(Number(value))}</dd></div>)}</dl><p className="small muted">ไม่รวมงวดที่ถูกรวมในใบแจ้งยอดซ้ำ และไม่รวมรายจ่ายประจำทั่วไป</p><h3 className="report-subtitle">รายจ่ายประจำที่จ่ายจริง</h3><dl className="summary-list">{groups(model.recurring).map(g=><div key={g.id}><dt>{g.name}</dt><dd>{money(g.amount)}</dd></div>)}</dl>{!model.recurring.size&&<p className="small muted">ไม่มีรายการ</p>}</details>
 <details className="panel"><summary className="plan-summary-trigger">ยอดตามแผนเทียบยอดชำระ ({model.schedule.length})</summary><p className="small muted">เลือกตามวันครบกำหนดเดิม ยอดชำระเป็นยอดสะสมถึงวันนี้ อาจอยู่คนละเดือน · ไม่รวมงวดที่รวมในใบแจ้งยอด</p>{model.schedule.length===0?<p className="small muted report-empty">ไม่มีรายการตามแผนในช่วงนี้</p>:<><p className="small muted table-scroll-hint">หากเห็นไม่ครบ ให้เลื่อนตารางเพื่อดูคอลัมน์เพิ่มเติม</p><div className="schedule-scroll report-table" tabIndex={0} role="region" aria-label="ยอดตามแผนและยอดชำระ"><table><thead><tr><th>รายการ / กำหนด</th><th>แผนเดิม</th><th>ยอดปัจจุบัน</th><th>ชำระสะสม</th><th>ยกยอด</th><th>คงเหลือ</th></tr></thead><tbody>{model.schedule.map(e=><tr key={e.id}><td>{e.name}<p className="small muted">{dateLabel(e.date)}</p></td><td>{money(e.originalAmount)}</td><td>{money(e.amount)}</td><td>{money(e.paid)}</td><td>{money(e.rolled)}</td><td>{money(e.remaining)}</td></tr>)}</tbody></table></div></>}</details>
 </>}
 {import.meta.env.DEV&&<MetricsPanel/>}
 </>
}

function SpendingRing({categories,total}:{categories:{amount:number;color:string}[];total:number}){
  let end=0
  const slices:string[]=[]
  for(const {amount,color} of categories){
    const start=end
    end+=amount/total*100
    slices.push(color+' '+start+'% '+end+'%')
  }
  return <span aria-hidden="true" className="spending-ring" style={{background:'conic-gradient('+slices.join(',')+')'}}/>
}
