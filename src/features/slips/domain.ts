import { isoDate } from '../transactions/domain'
import { parseMinor } from '../../lib/money'

const thaiMonths='มค กพ มีค เมย พค มิย กค สค กย ตค พย ธค'.split(' ')
const fullThaiMonths='มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม'.split(' ')
const englishMonths='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function slipTimestamp(value:string){
  const text=value.normalize('NFKC').trim().toLowerCase().replace(/[๐-๙]/g,digit=>String(digit.charCodeAt(0)-0x0e50))
  const m=/^(?:(?:วันที่|date)\s*:?\s*)?(\d{1,2})\s*([ก-๛a-z.,\s]+?)\s*(\d{4}|\d{2})(?:\s*[-–|,]?\s*(?:เวลา\s*)?((?:[01]?\d|2[0-3])[:.][0-5]\d)\s*(?:น\.?)?)?$/.exec(text)
  if(!m)return null
  const monthText=m[2].replace(/[.,\s]/g,'')
  const thaiMonth=Math.max(thaiMonths.indexOf(monthText),fullThaiMonths.indexOf(monthText))+1
  const month=thaiMonth||englishMonths.indexOf(monthText)+1
  const printedYear=Number(m[3])
  if(!month||(m[3].length===2&&!thaiMonth))return null
  const year=m[3].length===2?printedYear+2500-543:printedYear>=2500?printedYear-543:printedYear
  const date=year+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0')
  if(year<2000||year>2099||!isoDate.safeParse(date).success)return null
  return {date,time:m[4]?.length===5?m[4].replace('.',':'):''}
}
export function slipMoney(value:string){
  const raw=value.trim()
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(raw))return ''
  const clean=raw.replaceAll(',','')
  try{parseMinor(clean);return clean}catch{return ''}
}

export const bankNames={'004':'KBank','006':'KTB'} as const
export type BankCode=keyof typeof bankNames

// K PLUS and Krungthai NEXT mini QR: check TLV lengths and CRC-16/CCITT-FALSE before trusting the reference.
// This detects damaged payloads, not forged payments.
export function miniQr(payload:string):{code:BankCode;ref:string}|null{
  const m=/^00(\d{2})00060000010103(004|006)02(\d{2})([A-Za-z0-9]+)5102TH9104([A-F0-9]{4})$/.exec(payload)
  if(!m||+m[3]!==m[4].length||+m[1]!==21+m[4].length)return null
  let crc=65535
  for(const ch of payload.slice(0,-4)){
    crc^=ch.charCodeAt(0)<<8
    for(let i=0;i<8;i++)crc=((crc<<1)^((crc&32768)?0x1021:0))&65535
  }
  return crc===parseInt(m[5],16)?{code:m[2] as BankCode,ref:m[4]}:null
}
export async function referenceHash(ref:string,code:BankCode){
  if(!/^[A-Za-z0-9]{10,40}$/.test(ref))throw Error('ตรวจเลขที่รายการอีกครั้ง')
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('slip-v1:'+code+':'+ref.toUpperCase()))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export function classify(sender:string,payee:string,toBank=''){
  const clean=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase()
  const name=clean(payee)
  if(name&&name===clean(sender))return 'self'
  if(/payl+ater|บัตรเครดิต|สินเชื่อ|ชำระหนี้|ktc|krungsrifirstchoice|cardservices/.test(name))return 'payment'
  // KTB masks surnames. A shared visible prefix is a prompt to review, never proof of ownership.
  if(/กสิกรไทย|กรุงไทย/.test(toBank)&&sender.includes('*')){
    const visible=clean(sender).split('*')[0].replace(/^(นางสาว|นาย|นาง|น\.ส\.)/,'')
    const first=visible.slice(0,6)
    if(first.length===6&&name.replace(/^(นางสาว|นาย|นาง|น\.ส\.)/,'').startsWith(first))return 'self'
  }
  return 'expense'
}
export type SlipRead={
  amount:string;fee:string;date:string;time:string;sender:string;payee:string
  code:BankCode;toBank?:string;toDigits?:string
  qr:string;printed:string;heading:string;bank:string;foreign:boolean
}
