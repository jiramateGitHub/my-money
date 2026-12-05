export function bangkokToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value
  return [get('year'), get('month'), get('day')].join('-')
}
export const currentMonth = () => bangkokToday().slice(0, 7)
export const monthLabel = (month: string) => new Intl.DateTimeFormat('th-TH-u-ca-gregory', {month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'))
