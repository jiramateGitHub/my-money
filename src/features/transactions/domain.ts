import { z } from 'zod'
import { Timestamp } from 'firebase/firestore'
import type { Workspace } from '../settings/schema'
import { minorInput } from '../../lib/money'
import { bangkokToday, shiftMonth, dateAt } from '../../lib/dates'

export const isoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).refine(value => {
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value
}, 'วันที่ไม่ถูกต้อง')
const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)
const reference = z.string().min(1).max(300).refine(value => !value.includes('/'))
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
export const transactionFields = z.object({
  slipHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  slipTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  date:isoDate, month, title:z.string().trim().min(1,'กรุณาระบุชื่อรายการ').max(120),
  type:z.enum(['income','expense']), amountMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  status:z.enum(['settled','pending']), categoryId:id, subcategoryId:id.nullable(), paymentMethodId:id.nullable(),
  treatment:z.enum(['ordinary','cardPurchase','loanProceeds','installmentPurchase']), cardId:id.nullable(), billingMonth:month.nullable(), cardDue:isoDate.nullable(),
  replacesIncome:z.enum(['salary','extra']).optional(),
  occurrenceId:reference.nullable(),planId:id.nullable(),statementId:reference.nullable(),
  originPlanId:id.nullable().optional(),
  tripId:id.nullable().optional(),planningRelevant:z.boolean(),note:z.string().trim().max(1000),importKey:z.string().nullable(),
}).superRefine((entry,ctx)=>{
  const fail=(message:string)=>ctx.addIssue({code:'custom',message})
  if(entry.replacesIncome&&(entry.type!=='income'||entry.treatment!=='ordinary'||entry.occurrenceId||entry.planId||entry.statementId))fail('รายการแทนประมาณการต้องเป็นรายรับทั่วไป')
  if(entry.tripId&&entry.type!=='expense')fail('ทริปใช้กับรายจ่ายเท่านั้น')
  if(entry.month!==entry.date.slice(0,7))fail('เดือนของรายการไม่ตรงกับวันที่')
  if(entry.treatment==='cardPurchase'){
    if(entry.type!=='expense'||entry.status!=='settled'||!entry.cardId||!entry.billingMonth||!entry.cardDue||entry.paymentMethodId!==entry.cardId||entry.occurrenceId||entry.planId||entry.statementId)fail('ข้อมูลการซื้อผ่านบัตรไม่ถูกต้อง')
  }else if(entry.cardId||entry.billingMonth||entry.cardDue)fail('ข้อมูลรอบบัตรใช้กับรายการซื้อผ่านบัตรเท่านั้น')
  if(entry.treatment==='loanProceeds'&&(entry.type!=='income'||entry.status!=='settled'))fail('เงินกู้ที่ได้รับต้องเป็นรายรับจริง')
  if(entry.treatment==='installmentPurchase'&&(entry.type!=='expense'||entry.status!=='settled'||!entry.originPlanId||entry.occurrenceId||entry.planId||entry.statementId))fail('ข้อมูลการซื้อแบบผ่อนไม่ถูกต้อง')
  if(entry.originPlanId&&(entry.occurrenceId||entry.planId||entry.statementId))fail('รายการต้นทางต้องไม่ใช่รายการชำระที่เชื่อมแผน')
})
export const transactionSchema = transactionFields.safeExtend({
  id, schemaVersion:z.literal(1), revision:z.number().int().positive(),
  deletedAt:z.instanceof(Timestamp).nullable(),createdAt:z.instanceof(Timestamp),updatedAt:z.instanceof(Timestamp),
}).refine(entry=>entry.planningRelevant===(!entry.deletedAt&&isPlanningRelevant(entry)), 'ข้อมูลสำหรับแผนไม่สอดคล้องกัน')
export type EntryFields=z.infer<typeof transactionFields>
export type Entry=z.infer<typeof transactionSchema>
export type EntryDraft={type:Entry['type'];title:string;date:string;amountMinor:number;categoryId:string;subcategoryId:string|null;paymentMethodId:string|null;status:Entry['status'];treatment:Entry['treatment'];note:string;tripId?:string|null}
export const normalizeTitle=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('th-TH')
export const isPlanningRelevant=(entry:Pick<EntryFields,'status'|'occurrenceId'|'treatment'|'replacesIncome'|'originPlanId'>)=>!!entry.replacesIncome||entry.status==='pending'||!!entry.occurrenceId||entry.treatment==='cardPurchase'||entry.treatment==='installmentPurchase'||!!entry.originPlanId
export const linked=(entry:Pick<Entry,'occurrenceId'|'planId'|'statementId'>)=>Boolean(entry.occurrenceId||entry.planId||entry.statementId)
export const originated=(entry:Pick<EntryFields,'originPlanId'|'treatment'>)=>Boolean(entry.originPlanId)||entry.treatment==='installmentPurchase'
export const cashOutflow=(entry:Pick<EntryFields,'type'|'treatment'>)=>entry.type==='expense'&&entry.treatment!=='cardPurchase'&&entry.treatment!=='installmentPurchase'
export const consumptionPurchase=(entry:Pick<EntryFields,'type'|'treatment'|'occurrenceId'|'planId'|'statementId'>)=>entry.type==='expense'&&!linked(entry)&&(entry.treatment==='ordinary'||entry.treatment==='cardPurchase'||entry.treatment==='installmentPurchase')
export const sortEntries=(entries:Entry[])=>[...entries].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.toMillis()-a.createdAt.toMillis()||b.id.localeCompare(a.id))
export function cardCycle(date:string,card:{cutDay:number;payDay:number}){
  const month=date.slice(0,7)
  const billingMonth=date<=dateAt(month,card.cutDay)?month:shiftMonth(month,1)
  return {billingMonth,cardDue:dateAt(card.payDay>card.cutDay?billingMonth:shiftMonth(billingMonth,1),card.payDay)}
}
export function makeFields(draft:EntryDraft,workspace:Workspace,original?:Entry,today=bangkokToday()):EntryFields{
  if(original&&linked(original))throw new Error('รายการที่เชื่อมแผนต้องจัดการจาก Planning')
  if(draft.status==='settled'&&draft.date>today)throw new Error('วันที่ในอนาคตต้องใช้สถานะรอดำเนินการ')
  const category=workspace.categories.items.find(c=>c.id===draft.categoryId&&c.type===draft.type)
  if(!category||(category.archived&&original?.categoryId!==category.id))throw new Error('กรุณาเลือกหมวดหมู่ที่ใช้งานได้')
  if(draft.subcategoryId&&!category.children.some(c=>c.id===draft.subcategoryId&&(!c.archived||original?.subcategoryId===c.id&&original.categoryId===category.id)))throw new Error('หมวดหมู่ย่อยไม่ถูกต้อง')
  const trip=workspace.trips.items.find(t=>t.id===draft.tripId)
  if(draft.tripId&&(!trip||trip.archived&&original?.tripId!==trip.id))throw Error('กรุณาเลือกทริปที่ใช้งานได้')
  const method=workspace.methods.items.find(m=>m.id===draft.paymentMethodId)
  if(draft.paymentMethodId&&(!method||method.archived&&original?.paymentMethodId!==method.id))throw new Error('วิธีชำระไม่พร้อมใช้งาน')
  if(method?.kind==='credit'&&draft.treatment!=='cardPurchase')throw new Error('เลือกบัตรเครดิตได้เฉพาะรายการซื้อผ่านบัตร')
  if(draft.treatment==='cardPurchase'&&(method?.kind!=='credit'||!method.card))throw new Error('กรุณาเลือกบัตรเครดิต')
  const cycle=draft.treatment==='cardPurchase'&&method?.card?
    (original?.cardId===method.id&&original.date===draft.date&&original.billingMonth&&original.cardDue?
      {billingMonth:original.billingMonth,cardDue:original.cardDue}:cardCycle(draft.date,method.card)):null
  if(draft.treatment==='installmentPurchase')throw new Error('รายการผ่อนต้องบันทึกผ่านแบบฟอร์มผ่อนสินค้า')
  const fields:EntryFields={...draft,...(original?.slipHash?{slipHash:original.slipHash,...(original.slipTime?{slipTime:original.slipTime}:{})}:{}),tripId:draft.type==='expense'?draft.tripId??null:null,month:draft.date.slice(0,7),cardId:cycle?method!.id:null,
    billingMonth:cycle?.billingMonth??null,cardDue:cycle?.cardDue??null,occurrenceId:null,planId:null,statementId:null,originPlanId:original?.originPlanId??null,
    planningRelevant:isPlanningRelevant({...draft,occurrenceId:null,originPlanId:original?.originPlanId??null}),importKey:original?.importKey??null}
  if(original?.replacesIncome){
    if(fields.month!==original.month)throw Error('รายการแทนประมาณการต้องอยู่ในเดือนเดิม')
    fields.replacesIncome=original.replacesIncome
    fields.planningRelevant=true
  }
  return transactionFields.parse(fields)
}
export function reusableEntries(entries:Entry[],workspace:Workspace,type:Entry['type'],today=bangkokToday()){
  return sortEntries(entries.filter(entry=>!entry.deletedAt&&entry.status==='settled'&&entry.date<=today&&entry.type===type&&!linked(entry)&&entry.treatment!=='loanProceeds'&&
    workspace.categories.items.some(c=>c.id===entry.categoryId&&!c.archived)&&
    (!entry.paymentMethodId||workspace.methods.items.some(m=>m.id===entry.paymentMethodId&&!m.archived))))
}
export function repeatChoices(entries:Entry[],workspace:Workspace,type:Entry['type']){
  const seen=new Set<string>()
  return reusableEntries(entries,workspace,type).filter(e=>{
    const key=[normalizeTitle(e.title),e.categoryId,e.paymentMethodId].join('|')
    if(seen.has(key))return false
    seen.add(key);return true
  }).slice(0,12)
}
export function repeatDraft(entry:Entry,workspace:Workspace,today=bangkokToday()):EntryDraft{
  const category=workspace.categories.items.find(c=>c.id===entry.categoryId)
  return {type:entry.type,title:entry.title,date:today,amountMinor:entry.amountMinor,categoryId:entry.categoryId,
    subcategoryId:category?.children.some(c=>c.id===entry.subcategoryId&&!c.archived)?entry.subcategoryId:null,
    paymentMethodId:entry.paymentMethodId,status:'settled',treatment:entry.treatment,note:''}
}
export function suggestCategory(entries:Entry[],workspace:Workspace,type:Entry['type'],title:string){
  const key=normalizeTitle(title)
  if(!key)return null
  const entry=reusableEntries(entries,workspace,type).find(e=>normalizeTitle(e.title)===key)
  if(!entry)return null
  const draft=repeatDraft(entry,workspace)
  return {categoryId:draft.categoryId,subcategoryId:draft.subcategoryId}
}
export function sumMinor(values:number[]){
  const sum=values.reduce((a,b)=>a+b,0)
  if(!Number.isSafeInteger(sum))throw new Error('ยอดรวมเกินขอบเขตที่รองรับ')
  return sum
}
export function cashTotals(entries:Entry[],today=bangkokToday()){
  const actual=entries.filter(e=>!e.deletedAt&&e.status==='settled'&&e.date<=today)
  return {
    actualEarned:sumMinor(actual.filter(e=>e.type==='income'&&e.treatment!=='loanProceeds').map(e=>e.amountMinor)),
    cashIn:sumMinor(actual.filter(e=>e.type==='income').map(e=>e.amountMinor)),
    cashOut:sumMinor(actual.filter(cashOutflow).map(e=>e.amountMinor)),
    cardPurchases:sumMinor(actual.filter(e=>e.treatment==='cardPurchase').map(e=>e.amountMinor)),
    installmentPurchases:sumMinor(actual.filter(e=>e.treatment==='installmentPurchase').map(e=>e.amountMinor)),
    pendingIncome:sumMinor(entries.filter(e=>!e.deletedAt&&e.status==='pending'&&e.type==='income').map(e=>e.amountMinor)),
    pendingExpense:sumMinor(entries.filter(e=>!e.deletedAt&&e.status==='pending'&&e.type==='expense').map(e=>e.amountMinor)),
  }
}
export type Filters={start:string;end:string;search:string;type:string;status:string;categoryId:string;subcategoryId:string;tripId?:string}
export function filterEntries(entries:Entry[],filters:Filters,workspace:Workspace,allDates=false){
  const words=normalizeTitle(filters.search).split(' ').filter(Boolean)
  return sortEntries(entries.filter(e=>{
    if(filters.tripId===':none'?Boolean(e.tripId):filters.tripId&&e.tripId!==filters.tripId)return false
    if(e.deletedAt||!allDates&&(e.date<filters.start||e.date>filters.end)||filters.type&&e.type!==filters.type||filters.status&&e.status!==filters.status||filters.categoryId&&e.categoryId!==filters.categoryId||filters.subcategoryId&&e.subcategoryId!==filters.subcategoryId)return false
    const category=workspace.categories.items.find(c=>c.id===e.categoryId)
    const method=workspace.methods.items.find(m=>m.id===e.paymentMethodId)
    const haystack=normalizeTitle([e.title,e.note,workspace.trips.items.find(t=>t.id===e.tripId)?.name,category?.name,category?.children.find(c=>c.id===e.subcategoryId)?.name,method?.name].join(' '))
    return words.every(word=>haystack.includes(word))
  }))
}
export function monthsInRange(start:string,end:string){
  if(!isoDate.safeParse(start).success||!isoDate.safeParse(end).success||start>end)throw new Error('ช่วงวันที่ไม่ถูกต้อง')
  const months:string[]=[]
  for(let m=start.slice(0,7);m<=end.slice(0,7);m=shiftMonth(m,1)){months.push(m);if(months.length>120)throw new Error('เลือกช่วงเวลาไม่เกิน 10 ปีต่อครั้ง')}
  return months
}
export const csvVersion='my-money-transactions-v1'
export const csvColumns=['วันที่ (ค.ศ.)','รายการ','ประเภท','หมวดหมู่','หมวดหมู่ย่อย','จำนวนเงิน (บาท)','สถานะ','วิธีชำระ','หมายเหตุ','ลักษณะกระแสเงินสด','รหัสแผน','บัตรเครดิต','วันครบกำหนดบัตร','tripId','ชื่อทริป',
  'format','transactionId','categoryId','subcategoryId','paymentMethodId','tripStartDate','replacesIncome','slipHash','slipTime'] as const
export type CsvRecord=Record<typeof csvColumns[number],string>
export function transactionCsvRecord(e:Entry,workspace:Workspace):CsvRecord{
  const cat=workspace.categories.items.find(c=>c.id===e.categoryId),method=workspace.methods.items.find(m=>m.id===e.paymentMethodId)
  const trip=workspace.trips.items.find(t=>t.id===e.tripId)
  return {
    'วันที่ (ค.ศ.)':e.date,'รายการ':e.title,'ประเภท':e.type==='income'?'รายรับ':'รายจ่าย',
    'หมวดหมู่':cat?.name??e.categoryId,'หมวดหมู่ย่อย':cat?.children.find(c=>c.id===e.subcategoryId)?.name??'',
    'จำนวนเงิน (บาท)':minorInput(e.amountMinor),'สถานะ':e.status==='settled'?'เสร็จสิ้น':'รอดำเนินการ',
    'วิธีชำระ':method?.name??'','หมายเหตุ':e.note,'ลักษณะกระแสเงินสด':e.treatment,
    'รหัสแผน':e.occurrenceId??e.originPlanId??e.planId??e.statementId??'','บัตรเครดิต':e.cardId?method?.name??e.cardId:'','วันครบกำหนดบัตร':e.cardDue??'',
    tripId:e.tripId??'','ชื่อทริป':trip?.name??'',tripStartDate:trip?.startDate??'',
    format:csvVersion,transactionId:e.id,categoryId:e.categoryId,subcategoryId:e.subcategoryId??'',paymentMethodId:e.paymentMethodId??'',
    replacesIncome:e.replacesIncome??'',slipHash:e.slipHash??'',slipTime:e.slipTime??'',
  }
}
export function csvText(entries:Entry[],workspace:Workspace){
  // Escape literal apostrophes too, so reversing the Excel protection is unambiguous.
  const cell=(value:string)=>'"'+value.replace(/^(?:'|[\s\uFEFF]*[=+@-])/,match=>"'"+match).replace(/"/g,'""')+'"'
  const lines=[csvColumns.map(cell).join(',')]
  for(const e of entries){
    if(e.deletedAt)continue
    const row=transactionCsvRecord(e,workspace)
    lines.push(csvColumns.map(key=>cell(row[key])).join(','))
  }
  return '\uFEFF'+lines.join('\r\n')
}
