const bangkokDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
})
const thaiMonth = new Intl.DateTimeFormat('th-TH-u-ca-gregory', {month:'long',year:'numeric',timeZone:'UTC'})
const thaiDate = new Intl.DateTimeFormat('th-TH-u-ca-gregory',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})

export function bangkokToday(now = new Date()): string {
  const parts = bangkokDate.formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value
  return [get('year'), get('month'), get('day')].join('-')
}
export const currentMonth = () => bangkokToday().slice(0, 7)
export const monthLabel = (month: string) => thaiMonth.format(new Date(month+'-01T00:00:00Z'))
export const yearRange = (year: string) => ({start:year+'-01-01',end:year+'-12-31'})
export function shiftMonth(month:string,offset:number):string {
  const [year,m]=month.split('-').map(Number)
  const date=new Date(0);date.setUTCFullYear(year,m-1+offset,1)
  return String(date.getUTCFullYear()).padStart(4,'0')+'-'+String(date.getUTCMonth()+1).padStart(2,'0')
}
export function dateAt(month:string,day:number):string {
  const [year,m]=month.split('-').map(Number)
  const date=new Date(0);date.setUTCFullYear(year,m,0)
  return month+'-'+String(Math.min(Math.max(day,1),date.getUTCDate())).padStart(2,'0')
}
export function dateLabel(date:string):string {
  return thaiDate.format(new Date(date+'T00:00:00Z'))
}
