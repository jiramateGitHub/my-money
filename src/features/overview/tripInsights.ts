import { cashTotals,linked,sumMinor,sortEntries } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
export function tripSummary(entries:Entry[],tripId:string,today:string){
 const tagged=sortEntries(entries.filter(e=>!e.deletedAt&&e.type==='expense'&&e.tripId&&(!tripId||e.tripId===tripId)))
 const direct=tagged.filter(e=>!linked(e))
 const totals=cashTotals(direct,today),categories=new Map<string,number>()
 for(const e of direct)if(e.status==='settled'&&e.date<=today)categories.set(e.categoryId,sumMinor([categories.get(e.categoryId)??0,e.amountMinor]))
 return {...totals,entries:direct,categories,consumption:sumMinor([...categories.values()]),excluded:tagged.length-direct.length}
}