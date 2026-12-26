import { parseMinor } from '../../lib/money'
import type { Entry } from './domain'
import type { Occurrence } from '../planning/domain'

export function reviewStatement(text:string, purchases:Entry[], dues:Occurrence[]){
  const used=new Set<string>()
  return text.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
    const match=line.trim().match(/^(\d\d)\/(\d\d)\/(\d{2,4})\s+\d\d\/\d\d\/\d{2,4}\s+(.+?)\s+(-?[\d,]+\.\d\d)$/)
    if(!match)return {label:line,status:'ตรวจเอง'}
    const [,day,month,year,label,raw]=match
    const date=(year.length===2?'20':'')+year+'-'+month+'-'+day
    let amount:number
    try{amount=parseMinor(raw.replace(/[-,]/g,''))}catch{return {label,status:'ตรวจยอด'}}
    if(raw.startsWith('-'))return {label:line,status:/SMARTPAY/i.test(label)?'แปลงเป็นผ่อน':/PAYMENT/i.test(label)?'ชำระบัตร':'เครดิตคืน'}
    const fee=/INSTALLMENT FEE/i.test(label)
    const ordinal=label.match(/:\s*(\d+)\/\d+/)
    if(fee||ordinal){
      const candidates=dues.filter(e=>e.row&&(fee?e.row.feeMinor===amount||e.row.interestMinor===amount:e.row.ordinal===Number(ordinal?.[1])&&(e.row.principalMinor??e.amount)===amount))
      const key=(fee?'fee':'row')+candidates[0]?.id
      const status=candidates.length===1&&!used.has(key)?'ตรวจคู่กับ '+candidates[0].name:'ตรวจ'+(fee?'ค่าธรรมเนียม':'งวดผ่อน')
      used.add(key)
      return {label:line,status}
    }
    const matches=purchases.filter(e=>e.date===date&&Math.abs(e.amountMinor-amount)<=100)
    const one=matches.length===1?matches[0]:null
    const status=one?used.has(one.id)?'อาจซ้ำ':(one.amountMinor===amount?'วันและยอดตรง · ':'ยอดใกล้เคียง · ')+one.title:matches.length?'พบหลายรายการ':'ยังไม่พบคู่'
    if(one)used.add(one.id)
    return {label:line,status}
  })
}
