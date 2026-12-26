import { cashTotals,sumMinor } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
import { dueFor,forecastPreview } from '../planning/domain'
import type { Occurrence,PlanningData } from '../planning/domain'
import type { Finance } from '../settings/schema'

export type DashboardMetrics={
  cashBase:number|null
  cashBaseLabel:string
  cashBaseKnown:boolean
  spendable:number
  spendableLabel:string
  committed:number
  actualIncome:number
  forecastIncome:number
  actualOut:number
  remainingLiving:number
  forecastRemaining:number
}

/** Dashboard money rules
 * cashBase: opening cash + cashIn - cashOut from openingMonth through today, only when opening cash is set and intervening months are loaded. Otherwise unknown.
 * spendable: if cashBase is known, cashBase - remaining committed payments this month - remaining living budget. Already paid expenses are not subtracted again.
 * If cashBase is unknown, spendable is forecast remaining and labeled as an estimate. Forecast income is never treated as cash already received.
 */
export function dashboardMetrics(input:{
  today:string
  finance:Finance
  entries:Entry[]
  openingEntries:Entry[]
  events:Map<string,Occurrence>
  planning:PlanningData
  openingLoaded:boolean
}):DashboardMetrics{
  const current=input.today.slice(0,7)
  const [forecast]=forecastPreview(input.events,input.entries,input.finance,input.today,1,input.planning.financeHistory)
  const due=dueFor(input.events,current,input.today).filter(e=>e.cashRemaining>0)
  const committed=sumMinor(due.map(e=>e.cashRemaining))
  const monthTotals=cashTotals(input.entries.filter(e=>e.month===current),input.today)
  const canUseOpening=input.finance.openingCashMinor!==null&&input.finance.openingMonth<=current&&input.openingLoaded
  let cashBase:number|null=null
  if(canUseOpening){
    const history=cashTotals(input.openingEntries.filter(e=>e.month>=input.finance.openingMonth&&e.date<=input.today),input.today)
    cashBase=sumMinor([input.finance.openingCashMinor!,history.cashIn,-history.cashOut])
  }
  const spendable=cashBase===null?forecast.remaining:sumMinor([cashBase,-committed,-forecast.living])
  return {
    cashBase,
    cashBaseLabel:cashBase===null?'ยังไม่ทราบยอดเงินจริง':'เงินคงเหลือโดยประมาณ',
    cashBaseKnown:cashBase!==null,
    spendable,
    spendableLabel:cashBase===null?'เงินที่ยังใช้ได้โดยประมาณ':'เงินที่ยังใช้ได้เดือนนี้',
    committed,
    actualIncome:monthTotals.actualEarned,
    forecastIncome:forecast.expectedIncome,
    actualOut:monthTotals.cashOut,
    remainingLiving:forecast.living,
    forecastRemaining:forecast.remaining,
  }
}
