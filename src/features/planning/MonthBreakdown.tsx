import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { dateLabel, monthLabel } from '../../lib/dates'
import { money } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import type { Entry } from '../transactions/domain'
import type { Occurrence } from './domain'
import { expenseChanges, type MonthDetail } from './forecastDetails'
import './forecast.css'

const signed=(n:number)=>(n>0?'+':'')+money(n)
function Line({label,value,children}:{label:string;value:number;children?:ReactNode}){
  return <div className="fc-line"><div>{label}{children}</div><strong>{money(value)}</strong></div>
}
function Group({label,value,children}:{label:string;value:number;children:ReactNode}){
  return <details><summary><span>{label}</span><strong>{money(value)}</strong></summary>{children}</details>
}
export function Ending({row}:{row:MonthDetail}){
  return row.ending.length?<span className="fc-end">งวดสุดท้าย · {row.ending.join(' • ')}</span>:null
}
export function Changes({row,previous,label}:{row:MonthDetail;previous:MonthDetail;label:string}){
  const changes=expenseChanges(row,previous)
  const diff=row.out-previous.out
  if(!changes.length)return <p className="muted small">เงินออกเท่าเดิม{label}</p>
  return <details className="fc-change"><summary><span>เงินออก{diff>0?'เพิ่มขึ้น':diff<0?'ลดลง':'เท่าเดิม'}{label}</span><strong>{signed(diff)}</strong></summary>
    {changes.map(c=><div key={c.name} className="fc-line"><span>{c.name}</span><strong className={c.amount>0?'expense-text':'income-text'}>{signed(c.amount)}</strong></div>)}
  </details>
}

export function MonthBreakdown({row,workspace,previous,base}:{row:MonthDetail;workspace:Workspace;previous?:MonthDetail;base?:MonthDetail}){
  const real=!base
  function planLink(event:Occurrence){
    return real&&event.ownerId&&<Link aria-label={'แก้ไขแผน '+event.name} to={'/transactions?tab=debt&plan='+encodeURIComponent(event.ownerId)}>แก้ไขแผน</Link>
  }
  function bill(event:Occurrence){
    if(!event.statement)return null
    return <Group label="องค์ประกอบบิลเต็ม" value={event.amount}>
      {row.components(event).map((item,i)=>{
        const part=item.part
        return <Line key={i} label={item.name} value={item.amount}>
          {part&&<small>{row.installment(part)} · {dateLabel(part.due)} {planLink(part)}</small>}
        </Line>
      })}
    </Group>
  }
  function actual(entry:Entry){
    const event=row.events.get(entry.occurrenceId??'')
    return <Fragment key={entry.id}><Line label={entry.title} value={entry.amountMinor}>
      <small>{dateLabel(entry.date)} {event&&row.installment(event)}</small>
      {real&&<Link aria-label={'จัดการรายการ '+entry.title} to={event?'/transactions?tab=due&month='+event.due.slice(0,7)+'&payment='+encodeURIComponent(entry.id):entry.originPlanId?'/transactions?tab=debt&plan='+encodeURIComponent(entry.originPlanId):'/transactions?entry='+encodeURIComponent(entry.id)}>จัดการรายการ</Link>}
    </Line>{event&&bill(event)}</Fragment>
  }
  return <div className="fc-body">
    {base&&<><Changes row={row} previous={base} label="เทียบแผนจริง"/></>}
    {previous&&<Changes row={row} previous={previous} label={'จาก '+monthLabel(previous.month)}/>}
    <div className="fc-columns">
      <div>
        <Line label="รายรับรวม" value={row.income}/>
        {row.actualIncome>0&&<Group label="รับแล้ว" value={row.actualIncome}>{row.settled.filter(e=>e.type==='income'&&e.treatment!=='loanProceeds').map(actual)}</Group>}
        {row.due.filter(s=>s.event.type==='income').map(({event,amount})=><Line key={event.id} label={event.name} value={amount}><small>คาดว่าจะรับ {dateLabel(event.due)}</small></Line>)}
        {row.budgetLimit>0&&<Group label="งบใช้ชีวิตที่เหลือ" value={row.living}>
          {[...row.budgets,{...row.otherBudget,id:''}].filter(b=>b.limit||b.used).map(b=><Line key={b.id} label={b.id?workspace.categories.items.find(c=>c.id===b.id)?.name??b.id:'หมวดอื่น'} value={b.remaining}><small>ใช้และกันไว้ {money(b.used)} จาก {money(b.limit)}</small></Line>)}
        </Group>}
      </div>
      <div>
        <Line label="เงินออกทั้งหมด" value={row.out}/>
        {row.paid.length>0&&<Group label="จ่ายแล้ว" value={row.actualOut}>{row.paid.map(actual)}</Group>}
        {row.scheduledOut>0&&<p className="small muted">รอจ่ายรวม {money(row.scheduledOut)}</p>}
        {[...row.groups].map(([name,slices])=><Group key={name} label={name} value={slices.reduce((n,s)=>n+s.amount,0)}>
          {slices.map(({event:e,amount,deferred})=><Fragment key={e.id+deferred}>
            <Line label={e.name} value={amount}>
              <small>{deferred?'ส่วนที่เลื่อนจากบิลครบกำหนด':e.statement&&amount<e.cashRemaining?'ตามแผนจ่ายรอบนี้ · ครบกำหนด':'ครบกำหนด'} {dateLabel(e.due)}{e.estimated?' · ประมาณการ':''}</small>
              {e.kind==='recurring'&&<small>รายจ่ายประจำ</small>}
              {e.row&&<small>{row.installment(e)}</small>}
              {e.amount!==amount&&<small>ยอดเต็ม {money(e.amount)} · จ่ายแล้ว {money(e.paid)}</small>}
              {e.statement&&amount<e.cashRemaining&&!deferred&&<small>เลื่อนตามแผน {money(e.cashRemaining-amount)}</small>}
              {real&&<div className="fc-actions">
                <Link aria-label={(e.kind==='estimate'?'ยืนยันใบแจ้งยอด ':'ไปชำระ ')+e.name} to={'/transactions?tab=due&month='+e.due.slice(0,7)+'&pay='+encodeURIComponent(e.id)+'&slice='+(deferred?'later':'first')}>{e.kind==='estimate'?'ยืนยันใบแจ้งยอด':'ไปชำระ'}</Link>
                {planLink(e)}
                {e.paylater&&<Link aria-label={'แก้ไขบิล '+e.name} to={'/transactions?paylater=1&provider='+encodeURIComponent(e.paylater.methodId)}>แก้ไขบิล</Link>}
              </div>}
            </Line>{bill(e)}
          </Fragment>)}
        </Group>)}
        {row.living>0&&<Line label="กันไว้ใช้ชีวิต" value={row.living}/>}
      </div>
    </div>
    <Line label="เงินเหลือก่อนรวมเงินกู้" value={row.remaining}/>
    {row.financing!==0&&<><Line label="เงินกู้สุทธิ" value={row.financing}/><Line label="กระแสเงินสดสุทธิ" value={row.remaining+row.financing}/></>}
  </div>
}
