export function parseMinor(value: string): number {
  const clean = value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) throw new Error('ระบุจำนวนเงินเป็นตัวเลข ทศนิยมไม่เกินสองตำแหน่ง')
  const [whole, fraction = ''] = clean.split('.')
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(minor)) throw new Error('จำนวนเงินเกินขอบเขตที่รองรับ')
  return minor
}
export function parseMinorLoose(value: string): number {
  const clean = value.trim().replace(/บาท/gi, '').replace(/,/g, '').replace(/\s+/g, '')
  return parseMinor(clean)
}
export function parseMinorOrZero(value: string): number {
  const clean = value.trim()
  if (!clean) throw new Error('ระบุจำนวนเงิน')
  return parseMinorLoose(clean)
}
export const minorInput = (minor: number | null) => minor === null ? '' : Math.trunc(minor / 100) + '.' + String(minor % 100).padStart(2, '0')
const baht = new Intl.NumberFormat('th-TH', {style:'currency',currency:'THB'})
export const money = (minor: number) => baht.format(minor / 100)
