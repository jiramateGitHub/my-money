import { shiftMonth } from '../../lib/dates'
import { parseMinorLoose } from '../../lib/money'

export type PasteCell={raw:string;blank:boolean;value:number|null|undefined}

export function parsePayLaterAmount(value:string){
  if(!value.trim())return null
  try{return parseMinorLoose(value)}catch{return undefined}
}

export function splitClipboard(text:string):PasteCell[]{
  const normalized=text.replace(/\r\n/g,'\n').replace(/\r/g,'\n')
  const rows=normalized.split('\n')
  if(rows.length>1&&rows.at(-1)==='')rows.pop()
  return rows.flatMap(row=>{
    if(row.includes('\t'))return row.split('\t').map(cell=>({raw:cell,blank:!cell.trim(),value:parsePayLaterAmount(cell)}))
    return [{raw:row,blank:!row.trim(),value:parsePayLaterAmount(row)}]
  })
}

export function monthsFrom(start:string,count:number){
  return Array.from({length:count},(_,i)=>shiftMonth(start,i))
}

export function applyPaste(months:string[],from:number,text:string){
  const cells=splitClipboard(text)
  if(!cells.length)return {months,amounts:{} as Record<string,string>,error:'ไม่มีข้อมูลที่วางได้'}
  if(cells.some(cell=>!cell.blank&&cell.value===undefined))return {months,amounts:{} as Record<string,string>,error:'วางได้เฉพาะตัวเลข ช่องว่าง หรือศูนย์'}
  const next=[...months]
  const start=next[from]??next.at(-1)
  if(!start)return {months,amounts:{},error:'ยังไม่มีเดือนให้วางยอด'}
  while(from+cells.length>next.length)next.push(shiftMonth(next.at(-1)!,1))
  const amounts:Record<string,string>={}
  cells.forEach((cell,i)=>{
    const month=next[from+i]
    if(!month||cell.blank)return
    amounts[month]=cell.raw.trim()
  })
  return {months:next,amounts,error:''}
}

export function insertMissingMonths(months:string[]){
  if(!months.length)return months
  const ordered=[...new Set(months)].sort()
  const filled:string[]=[]
  for(let month=ordered[0];month<=ordered.at(-1)!;month=shiftMonth(month,1))filled.push(month)
  return filled
}
