import { monthLabel } from '../../lib/dates'
import type { Workspace } from '../settings/schema'
import { cashOutflow } from '../transactions/domain'
import type { forecastPreview, Occurrence, PlanningData } from './domain'

type Preview = ReturnType<typeof forecastPreview>[number]
export type Slice = Preview['due'][number]

export function forecastDetails(rows:Preview[], data:PlanningData, events:Map<string,Occurrence>, workspace:Workspace){
  const methods = new Map(workspace.methods.items.map(m=>[m.id,m.name]))
  const plans = new Map(data.plans.map(p=>[p.id,p]))
  const schedules = new Map<string,Occurrence[]>()
  for(const event of events.values()){
    if(!event.row || !event.ownerId || event.cancelled) continue
    const list=schedules.get(event.ownerId)??[]
    list.push(event)
    schedules.set(event.ownerId,list)
  }
  function installment(event:Occurrence){
    const plan=plans.get(event.ownerId??'')
    if(!event.row || plan?.kind!=='installment')return ''
    return 'งวด '+event.row.ordinal+'/'+plan.terms.rows.length+' · ตามตารางถึง '+monthLabel(plan.terms.rows.at(-1)!.dueDate.slice(0,7))
  }
  function components(event:Occurrence):{name:string;amount:number;part?:Occurrence}[]{
    const bill=event.statement
    if(!bill)return []
    return [
      {name:'ยอดซื้อ',amount:bill.purchasesMinor},
      {name:'ค่าธรรมเนียม',amount:bill.feesMinor},
      {name:'ยอดยกมา',amount:bill.openingBalanceMinor},
      ...bill.covered.map(item=>{
        const part=events.get(item.occurrenceId)!
        return {name:part.name,amount:item.amountMinor,part}
      })
    ].filter(item=>item.amount>0)
  }
  // A statement may split across months. Only the last cash slice ends the schedule.
  const lastSlice=new Map<string,string>()
  const endings=new Map<string,string[]>()
  for(const row of rows)for(const {event} of row.due){
    lastSlice.set(event.id,row.month)
    const entry=event.pendingEntry
    if(entry?.originPlanId&&entry.id.startsWith('scenario-settle-')){
      const plan=plans.get(entry.originPlanId)
      if(plan)endings.set(row.month,[...endings.get(row.month)??[],plan.name+' (จำลองปิดหนี้)'])
    }
  }
  for(const [id,list] of schedules){
    const plan=plans.get(id)
    if(plan?.kind!=='installment'||!list.some(e=>e.row?.ordinal===plan.terms.rows.length))continue
    const months=list.flatMap(e=>{
      const source=events.get(e.coveredBy??'')??e
      return [lastSlice.get(source.id)??'',
        ...source.payments.map(p=>p.month),...(source.cashRemaining?[source.due.slice(0,7)]:[])]
    })
    const last=months.sort().at(-1)
    if(last)endings.set(last,[...endings.get(last)??[],plan.name])
  }
  return rows.map(row=>{
    const groups=new Map<string,Slice[]>()
    const costs=new Map<string,number>()
    function add(name:string,amount:number){costs.set(name,(costs.get(name)??0)+amount)}
    const paid=row.settled.filter(cashOutflow)
    for(const entry of paid){
      const source=events.get(entry.occurrenceId??'')
      const card=methods.get(source?.cardId??'')
      add(source?.row&&card?card+' · '+source.name:card??source?.name??entry.title,entry.amountMinor)
    }
    for(const slice of row.due.toSorted((a,b)=>a.event.due.localeCompare(b.event.due))){
      const e=slice.event
      if(e.type==='income')continue
      const group=methods.get(e.cardId??'')??(e.paylater?methods.get(e.methodId??''):undefined)??e.name
      groups.set(group,[...groups.get(group)??[],slice])
      add(e.row&&e.cardId?group+' · '+e.name:group,slice.amount)
    }
    add('งบใช้ชีวิตที่เหลือ',row.living)
    return {...row,groups,paid,costs,installment,components,events,ending: endings.get(row.month)??[]}
  })
}
export type MonthDetail=ReturnType<typeof forecastDetails>[number]
export function expenseChanges(row:MonthDetail,previous:MonthDetail){
  return [...new Set([...row.costs.keys(),...previous.costs.keys()])]
    .map(name=>({name,amount:(row.costs.get(name)??0)-(previous.costs.get(name)??0)}))
    .filter(change=>change.amount!==0).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
}
