import { dateAt } from '../../lib/dates'
import { cashTotals, type Entry } from './domain'

// Partition the filtered ledger before pagination. Plans and statements aren't cash entries.
export function calendarMonth(entries:Entry[],month:string,today:string){
  const byDate=new Map<string,Entry[]>()
  for(const entry of entries){
    if(entry.deletedAt||entry.date.slice(0,7)!==month)continue
    const group=byDate.get(entry.date)
    if(group)group.push(entry)
    else byDate.set(entry.date,[entry])
  }
  const length=Number(dateAt(month,31).slice(-2))
  return Array.from({length},(_,i)=>{
    const date=dateAt(month,i+1)
    const rows=byDate.get(date)??[]
    return {date,rows,...cashTotals(rows,today)}
  })
}
