import { CalendarDays, List } from 'lucide-react'
import { dateLabel, monthLabel } from '../../lib/dates'
import { money } from '../../lib/money'
import type { calendarMonth } from './calendar'
import './calendar.css'

export function LedgerViewSwitch({calendar,change}:{calendar:boolean;change:(calendar:boolean)=>void}){
  return <div className="ledger-switch" role="group" aria-label="รูปแบบการแสดงผล">
    <button type="button" aria-pressed={!calendar} onClick={()=>change(false)}><List size={17}/>รายการ</button>
    <button type="button" aria-pressed={calendar} onClick={()=>change(true)}><CalendarDays size={17}/>ปฏิทิน</button>
  </div>
}

type Day=ReturnType<typeof calendarMonth>[number]
const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumSignificantDigits:3})
const full=new Intl.NumberFormat('en-US',{maximumFractionDigits:2})
function CellAmount({minor,income=false}:{minor:number;income?:boolean}){
  if(!minor)return null
  const value=full.format(minor/100)
  const short=value.length<=5?value:compact.format(minor/100)
  return <strong className={income?'income-text':'expense-text'}>
    {income?'+':'−'}<span className="cell-wide">{value.length<=9?value:short}</span><span className="cell-small">{short}</span>
  </strong>
}

type Props={
  days:Day[]; selected:Day; today:string; months:string[]; start?:string; end?:string
  select:(date:string)=>void
}
export function CashCalendar({days,selected,today,months,start,end,select}:Props){
  const month=selected.date.slice(0,7)
  const offset=new Date(days[0].date+'T00:00:00Z').getUTCDay()
  return <section className="cash-calendar" aria-label="ปฏิทินเงินสด">
    <div className="cash-calendar-head">
      {months.length>1?<select aria-label="เดือนในช่วงที่เลือก" value={month} onChange={e=>{
        const next=e.target.value
        select(start?.startsWith(next)?start:next+'-01')
      }}>
        {months.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}
      </select>:<h2>{monthLabel(month)}</h2>}
      <div className="calendar-legend small"><span className="income-text">+ เข้า</span><span className="expense-text">− ออก</span>
        <span><i className="wait-dot"/> รอรับ/จ่าย</span><span><i className="credit-dot"/> บัตร/ผ่อน</span>
      </div>
    </div>
    <div className="cash-calendar-grid">
      {['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'].map(label=><span key={label}>{label}</span>)}
      {days.map(({date,rows,cashIn,cashOut,pendingIncome,pendingExpense,cardPurchases,installmentPurchases},i)=>{
        const pending=!!(pendingIncome||pendingExpense),credit=!!(cardPurchases||installmentPurchases)
        const description=[dateLabel(date),rows.length+' รายการ','เงินเข้า '+money(cashIn),'เงินออก '+money(cashOut),
          pending&&'รอรับหรือรอจ่าย',credit&&'ซื้อผ่านบัตรหรือผ่อน'].filter(Boolean).join(' · ')
        return <button key={date} type="button" style={i===0?{gridColumnStart:offset+1}:undefined}
          disabled={!!(start&&date<start||end&&date>end)} aria-current={date===today?'date':undefined}
          aria-pressed={selected.date===date} aria-label={description} title={description} onClick={()=>select(date)}>
          <span>{i+1}{pending&&<i className="wait-dot"/>}{credit&&<i className="credit-dot"/>}</span>
          <CellAmount minor={cashIn} income/><CellAmount minor={cashOut}/>
        </button>
      })}
    </div>
    <p className="small muted">เงินเข้ารวมเงินกู้ · ซื้อผ่านบัตรและผ่อนนับเงินออกเมื่อจ่ายจริง</p>
    <p className="small muted cell-small">แตะวันเพื่อดูยอดเต็ม · K = พัน · M = ล้าน</p>
  </section>
}

export function DaySummary({day}:{day:Day}){
  return <div className="day-summary" aria-live="polite">
    <div><h2>{dateLabel(day.date)}</h2><span className="small muted">{day.rows.length} รายการ</span></div>
    <div className="day-net">เงินสดสุทธิ <strong>{money(day.cashIn-day.cashOut)}</strong></div>
    <div className="small"><span className="income-text">เข้า {money(day.cashIn)}</span><span className="expense-text">ออก {money(day.cashOut)}</span></div>
    {!!(day.pendingIncome||day.pendingExpense)&&<p className="small pending-tag">รอรับ {money(day.pendingIncome)} · รอจ่าย {money(day.pendingExpense)}</p>}
  </div>
}
