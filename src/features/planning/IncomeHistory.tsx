import { useState } from 'react'
import { LoadingState,LoadFailure } from '../../components/QueryState'
import { YearPicker } from '../../components/YearPicker'
import { monthLabel,shiftMonth,yearRange } from '../../lib/dates'
import { money } from '../../lib/money'
import { cashTotals,monthsInRange } from '../transactions/domain'
import { useMonthlyEntries } from '../transactions/useMonthlyEntries'

export function IncomeHistory({uid,today}:{uid:string;today:string}){
  const lastMonth=shiftMonth(today.slice(0,7),-1)
  const lastYear=lastMonth.slice(0,4)
  const [open,setOpen]=useState(false)
  const [year,setYear]=useState(lastYear)
  const range=yearRange(year)
  const months=open?monthsInRange(range.start,range.end).filter(month=>month<=lastMonth):[]
  const data=useMonthlyEntries(uid,months)

  return <details className="panel" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="plan-summary-trigger">รายรับจริงย้อนหลัง</summary>
    {open&&<>
      <YearPicker value={year} onChange={setYear} max={Number(lastYear)}/>
      <p className="small muted">ยอดที่รับแล้วของเดือนที่ผ่านมา หักรายการเงินกู้ออก</p>
      {data.error?<LoadFailure title="โหลดรายรับย้อนหลังไม่สำเร็จ" error={data.error} fetching={data.fetching} retry={()=>void data.refresh()}/>
        :!data.complete?<LoadingState title="กำลังโหลดรายรับย้อนหลัง" detail={`โหลดแล้ว ${data.loaded}/${months.length} เดือน`}/>
        :<div className="schedule-scroll"><table aria-label="รายรับจริงย้อนหลัง">
          <thead><tr><th scope="col">เดือน</th><th scope="col">รายรับจริง</th></tr></thead>
          <tbody>{months.map(month=><tr key={month}>
            <th scope="row">{monthLabel(month)}</th>
            <td>{money(cashTotals(data.entries.filter(entry=>entry.month===month),today).actualEarned)}</td>
          </tr>)}</tbody>
        </table></div>}
    </>}
  </details>
}
