import { Timestamp } from 'firebase/firestore'
import { z } from 'zod'
import { parseWorkspace,financeSchema,schemas,tripSchema } from '../settings/schema'
import type { Workspace,WorkspaceKey } from '../settings/schema'
import { transactionSchema,transactionFields,makeFields,isoDate,linked,normalizeTitle,csvColumns,csvVersion,transactionCsvRecord,type CsvRecord } from '../transactions/domain'
import type { Entry,EntryFields } from '../transactions/domain'
import { planSchema,statementSchema,adjustmentSchema,buildOccurrences,statementTotal,paylaterBillSchema,paylaterBillsOf,scenarioSchema } from '../planning/domain'
import type { PlanningData,Scenario } from '../planning/domain'
import { parseMinor } from '../../lib/money'
import { bangkokToday } from '../../lib/dates'
import { maxDataBytes } from './files'

export const workspacePaths:Record<WorkspaceKey,string>={profile:'',categories:'masters/categories',methods:'masters/paymentMethods',trips:'masters/trips',preferences:'configs/preferences',finance:'configs/finance'}
export const groups=['transactions','plans','statements','adjustments','monthlyConfigs','paylaterBills','scenarios'] as const
export type Group=typeof groups[number]
export const configAuditSchema=z.object({createdAt:z.instanceof(Timestamp).optional(),updatedAt:z.instanceof(Timestamp).optional()})
export type ConfigAudit=Record<string,z.infer<typeof configAuditSchema>>
export type Backup={format:'my-money-backup';schemaVersion:1;exportedAt:string;workspace:Workspace;planning:PlanningData;transactions:Entry[];scenarios?:Scenario[];configAudit?:ConfigAudit}
const stamp=z.object({seconds:z.number().int(),nanoseconds:z.number().int().min(0).max(999999999)})
function revive(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('รูปแบบ document ไม่ถูกต้อง')
 const raw={...value} as Record<string,unknown>
 for(const key of ['createdAt','updatedAt','deletedAt'])if(raw[key]!=null){const t=stamp.parse(raw[key]);raw[key]=new Timestamp(t.seconds,t.nanoseconds)}
 return raw
}
export function serializeBackup(b:Backup){
 const {entries,...planning}=b.planning
 void entries
 return JSON.stringify({...b,planning:{...planning,financeHistory:planning.financeHistory??[],paylaterBills:paylaterBillsOf(b.planning)},scenarios:b.scenarios??[]})
}
export function backupFile(b:Backup){
 const text=serializeBackup(b)
 const file=new Blob([text],{type:'application/json'})
 if(file.size>maxDataBytes)throw Error('ไฟล์สำรองเกิน 20 MB ที่ระบบกู้คืนรองรับ ยังไม่ได้สร้างไฟล์')
 // Check the actual wire format, including Timestamp conversion, before offering the download.
 const decoded=parseBackup(text)
 const rows=backupRows(decoded),original=backupRows(b)
 if(rows.length!==original.length||rows.some((r,i)=>canonical(r)!==canonical(original[i]))||canonical(decoded.configAudit)!==canonical(b.configAudit))
  throw Error('ตรวจสอบไฟล์สำรองไม่ผ่าน ข้อมูลไม่ตรงกับต้นฉบับ')
 return file
}
export function canonical(value:unknown):string{
 if(value instanceof Timestamp)return JSON.stringify([value.seconds,value.nanoseconds])
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
 if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}'
 return JSON.stringify(value)??'null'
}
export function parseBackup(text:string):Backup{
 const raw=z.object({
  format:z.literal('my-money-backup'),schemaVersion:z.literal(1),exportedAt:z.iso.datetime(),
  workspace:z.object(schemas),configAudit:z.record(z.string(),z.unknown()).optional(),
  planning:z.object({plans:z.array(z.unknown()),statements:z.array(z.unknown()),adjustments:z.array(z.unknown()),financeHistory:z.array(financeSchema),paylaterBills:z.array(z.unknown()).optional()}),
  transactions:z.array(z.unknown()),scenarios:z.array(z.unknown()).optional(),
 }).parse(JSON.parse(text))
 const workspace=parseWorkspace(raw.workspace)
 const transactions=raw.transactions.map(v=>transactionSchema.parse(revive(v)))
 const planning:PlanningData={plans:raw.planning.plans.map(v=>planSchema.parse(revive(v))),statements:raw.planning.statements.map(v=>statementSchema.parse(revive(v))),adjustments:raw.planning.adjustments.map(v=>adjustmentSchema.parse(revive(v))),financeHistory:raw.planning.financeHistory,entries:transactions.filter(e=>e.planningRelevant&&!e.deletedAt),paylaterBills:(raw.planning.paylaterBills??[]).map(v=>paylaterBillSchema.parse(revive(v)))}
 const b:Backup={format:raw.format,schemaVersion:1,exportedAt:raw.exportedAt,workspace,planning,transactions,scenarios:(raw.scenarios??[]).map(v=>scenarioSchema.parse(revive(v)))}
 if(raw.configAudit)b.configAudit=Object.fromEntries(Object.entries(raw.configAudit).map(([path,value])=>[path,configAuditSchema.parse(revive(value))]))
 validateBackup(b)
 return b
}
export function validateBackup(b:Backup,today=bangkokToday()){
 const ws=parseWorkspace(b.workspace),p=b.planning
 const configs=new Set([...Object.values(workspacePaths),...(p.financeHistory??[]).map(f=>'monthlyConfigs/'+f.effectiveMonth)])
 for(const [path,audit] of Object.entries(b.configAudit??{})){
  if(!configs.has(path))throw Error('ประวัติการตั้งค่าอ้างถึงเอกสารที่ไม่มี')
  configAuditSchema.parse(audit)
 }
 const unique=(ids:string[])=>{if(new Set(ids).size!==ids.length)throw Error('รหัสซ้ำในไฟล์สำรอง')}
 unique(b.transactions.map(e=>e.id));unique(p.plans.map(e=>e.id));unique(p.statements.map(e=>e.id));unique(p.adjustments.map(e=>e.occurrenceId));unique((p.financeHistory??[]).map(e=>e.effectiveMonth));unique(paylaterBillsOf(p).map(e=>e.id));unique((b.scenarios??[]).map(e=>e.id))
 const cat=(id:string,type:string,child:string|null)=>ws.categories.items.some(c=>c.id===id&&c.type===type&&(!child||c.children.some(s=>s.id===child)))
 const method=(id:string|null)=>!id||ws.methods.items.some(m=>m.id===id)
 const card=(id:string)=>ws.methods.items.some(m=>m.id===id&&m.kind==='credit')
 const references=b.transactions.flatMap(e=>e.slipHash?[e.slipHash]:[])
 if(new Set(references).size!==references.length)throw Error('พบเลขอ้างอิงสลิปซ้ำในไฟล์สำรอง')
 for(const e of b.transactions){
  transactionSchema.parse(e)
  if(e.tripId&&!ws.trips.items.some(t=>t.id===e.tripId))throw Error('รายการอ้างถึงทริปที่ไม่มี')
  if(!cat(e.categoryId,e.type,e.subcategoryId)||!method(e.paymentMethodId)||e.cardId&&!card(e.cardId)||!e.deletedAt&&e.status==='settled'&&e.date>today)throw Error('รายการอ้างถึงหมวด วิธีชำระ หรือวันที่ไม่ถูกต้อง')
 }
 for(const e of p.plans){planSchema.parse(e);if(!cat(e.categoryId,'expense',e.subcategoryId)||!method(e.methodId))throw Error('แผนอ้างถึงหมวดหรือวิธีชำระที่ไม่มี')}
 for(const s of p.statements){statementSchema.parse(s);if(!card(s.cardId)||statementTotal(s)<=0)throw Error('ใบแจ้งยอดไม่ถูกต้อง')}
 for(const bill of paylaterBillsOf(p)){paylaterBillSchema.parse(bill);if(!ws.methods.items.some(m=>m.id===bill.methodId&&m.kind==='paylater'))throw Error('ยอดบิล Pay Later อ้างถึงผู้ให้บริการที่ไม่มี')}
 for(const scenario of b.scenarios??[])scenarioSchema.parse(scenario)
 for(const a of p.adjustments)adjustmentSchema.parse(a)
 for(const r of backupRows(b)){if(r.path.split('/').some(part=>part==='.'||part==='..'||/^__.*__$/.test(part)))throw Error('รหัส document ไม่ถูกต้อง')}
 for(const h of p.financeHistory??[]){financeSchema.parse(h);if(!cat(h.salaryCategoryId,'income',null)||!cat(h.extraCategoryId,'income',null)||h.additions.some(a=>!cat(a.categoryId,'income',null))||Object.keys(h.categoryBudgets).some(id=>!cat(id,'expense',null)))throw Error('ประวัติงบอ้างถึงหมวดที่ไม่มี')}
 const events=buildOccurrences({...p,entries:b.transactions.filter(e=>e.planningRelevant&&!e.deletedAt)},ws,today)
 const plansById=new Map(p.plans.map(plan=>[plan.id,plan]))
 const activeById=new Map(b.transactions.filter(e=>!e.deletedAt).map(e=>[e.id,e]))
 for(const e of activeById.values()){
  if(e.occurrenceId){const v=events.get(e.occurrenceId);if(!v||v.type!==e.type||v.ownerId!==e.planId||(v.statement?.id??null)!==e.statementId)throw Error('รายการชำระอ้างถึงแผนหรือใบแจ้งยอดไม่ถูกต้อง')}
  else if(e.planId||e.statementId)throw Error('รายการชำระไม่มีรหัสกำหนดจ่าย')
  if(e.originPlanId){
   const plan=plansById.get(e.originPlanId)
   if(plan?.kind!=='installment')throw Error('รายการต้นทางอ้างถึงแผนผ่อนที่ไม่มี')
   if(e.treatment!=='ordinary'&&plan.terms.originTransactionId&&plan.terms.originTransactionId!==e.id)
    throw Error('รายการต้นทางไม่ตรงกับแผนผ่อน')
  }
 }
 for(const plan of p.plans){
  if(plan.kind==='installment'&&plan.terms.originTransactionId){
   const origin=activeById.get(plan.terms.originTransactionId)
   if(!origin||origin.originPlanId!==plan.id||!['installmentPurchase','loanProceeds'].includes(origin.treatment))throw Error('แผนผ่อนอ้างถึงรายการต้นทางที่ไม่ตรงกัน')
  }
 }
 for(const s of p.statements){
  const total=b.transactions.filter(e=>!e.deletedAt&&e.cardId===s.cardId&&e.billingMonth===s.billingMonth).reduce((a,e)=>a+e.amountMinor,0)
  if(total>s.purchasesMinor)throw Error('ยอดซื้อเกินใบแจ้งยอด')
 }
}
export type DocumentRow={path:string;value:Record<string,unknown>}
export function backupRows(b:Backup):DocumentRow[]{
 const collection=(name:Group,docs:{id:string}[])=>docs.map(({id,...value})=>({path:name+'/'+id,value}))
 const {planning}=b
 // Restore earlier statements first so rollover references are valid at every batch boundary.
 const statements=[...planning.statements].sort((a,b)=>a.billingMonth.localeCompare(b.billingMonth)||a.id.localeCompare(b.id))
 return [
  ...(Object.keys(workspacePaths) as WorkspaceKey[]).map(k=>({path:workspacePaths[k],value:{...b.workspace[k]}})),
  ...(planning.financeHistory??[]).map(v=>({path:'monthlyConfigs/'+v.effectiveMonth,value:{...v}})),
  ...collection('plans',planning.plans),
  ...collection('statements',statements),
  ...collection('paylaterBills',paylaterBillsOf(planning)),
  ...collection('scenarios',b.scenarios??[]),
  ...planning.adjustments.map(v=>({path:'adjustments/'+v.occurrenceId,value:{...v}})),
  ...collection('transactions',b.transactions),
 ]
}
export function parseCsv(text:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false
 for(let i=0;i<text.length;i++){
  const c=text[i];if(i===0&&c==='\uFEFF')continue
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c==='"'&&!cell&&!closed){quoted=true;continue}
  if(c===','||c==='\n'||c==='\r'){row.push(cell);cell='';closed=false;if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;rows.push(row);row=[]}continue}
  if(closed||c==='"')throw Error('CSV มีเครื่องหมายคำพูดไม่ถูกต้อง')
  cell+=c
 }
 if(quoted)throw Error('CSV มีข้อความที่ปิดเครื่องหมายคำพูดไม่ครบ')
 if(cell||row.length||closed)rows.push([...row,cell])
 return rows
}
const dateFrom=(value:string)=>{
 let v=value.trim()
 if(/^\d{4,6}$/.test(v)){const n=Number(v);if(n>=61&&n<=2958465)v=new Date(Date.UTC(1899,11,30)+n*86400000).toISOString().slice(0,10)}
 const m=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
 if(m){let y=Number(m[3]);if(y>=2500&&y<=2700)y-=543;v=y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')}
 return isoDate.parse(v)
}
export type SourceRow={row:number;sourceId:string;date:string;title:string;category:string;status:string;amount:string;note:string;tripId?:string;tripName?:string;tripStartDate?:string;allowSameFingerprint?:boolean;standard?:CsvRecord}
function standardRows(rows:string[][],header:number):SourceRow[]{
 const keys=rows[header].map(s=>s.trim())
 if(new Set(keys).size!==keys.length||!csvColumns.every(key=>keys.includes(key)))
  throw Error('หัวตาราง CSV ไม่ครบหรือซ้ำ กรุณาส่งออก CSV รุ่นล่าสุดจาก My Money')
 const indices=csvColumns.map(key=>keys.indexOf(key))
 return rows.slice(header+1).flatMap((cells,i)=>{
  if(!cells.some(s=>s.trim()))return []
  const row=header+i+2
  if(cells.length!==keys.length)throw Error('จำนวนคอลัมน์ไม่ตรงกับหัวตารางที่แถว '+row)
  const r=Object.fromEntries(csvColumns.map((key,j)=>[key,cells[indices[j]].trim().replace(/^'(?='|[=+@-])/,'')])) as CsvRecord
  if(r.format!==csvVersion)throw Error('ไม่รองรับเวอร์ชัน CSV ที่แถว '+row)
  return [{row,standard:r,sourceId:r.transactionId,date:r['วันที่ (ค.ศ.)'],title:r['รายการ'],category:r['หมวดหมู่'],
   status:r['สถานะ'],amount:r['จำนวนเงิน (บาท)'],note:r['หมายเหตุ'],tripId:r.tripId,tripName:r['ชื่อทริป'],tripStartDate:r.tripStartDate}]
 })
}
export function tripRows(csv:string):SourceRow[]{
 const rows=parseCsv(csv)
 const first=rows.findIndex(r=>r.some(s=>s.trim()))
 if(first>=0&&rows[first].some(s=>['format','transactionId','วันที่ (ค.ศ.)'].includes(s.trim())))return standardRows(rows,first)
 const required=['วันที่','รายการ','หมวดหมู่','สถานะ','จำนวนเงิน','transactionIds']
 const header=rows.findIndex(r=>required.every(v=>r.map(s=>s.trim()).includes(v)))
 if(header<0)throw Error('ไม่พบหัวตารางที่ต้องการใน CSV: '+required.join(', '))
 const keys=rows[header].map(s=>s.trim())
 if(new Set(keys.filter(Boolean)).size!==keys.filter(Boolean).length)throw Error('ชื่อคอลัมน์ซ้ำ')
 return rows.slice(header+1).map((r,i)=>({r,i})).filter(({r})=>r.some(s=>s.trim())).map(({r,i})=>{
  const get=(k:string)=>r[keys.indexOf(k)]?.trim()??''
  return {row:header+i+2,sourceId:get('transactionIds'),date:get('วันที่'),title:get('รายการ'),category:get('หมวดหมู่'),status:get('สถานะ'),amount:get('จำนวนเงิน'),note:get('หมายเหตุ'),tripId:get('tripId'),tripName:get('ชื่อทริป'),tripStartDate:get('tripStartDate'),allowSameFingerprint:get('ยืนยันแยกรายการ')==='ใช่'}
 })
}
// Source IDs distinguish separate trips with the same name.
export function withImportedTrips(ws:Workspace,rows:SourceRow[]):Workspace{
 const items=[...ws.trips.items],incoming=new Map<string,{name:string;startDate:string|null}>()
 for(const row of rows){
  if(!row.tripId&&!row.tripName)continue
  const t=tripSchema.parse({id:row.tripId,name:row.tripName,startDate:row.tripStartDate||null,archived:false})
  const previous=incoming.get(t.id)
  if(previous&&(previous.name!==t.name||previous.startDate!==t.startDate))throw Error('ข้อมูลทริปใน CSV ไม่ตรงกัน')
  incoming.set(t.id,{name:t.name,startDate:t.startDate})
  if(!items.some(v=>v.id===t.id))items.push(t)
 }
 return parseWorkspace({...ws,trips:{...ws.trips,items}})
}
export type ExistingCsvMode='update'|'delete'
export type ImportRow={source:SourceRow;id:string;fields?:EntryFields;issue?:string;warning?:string;alreadyPresent?:boolean;previousAmountMinor?:number;operation?:ExistingCsvMode}
export const fingerprint=(e:Pick<EntryFields,'date'|'type'|'title'|'amountMinor'>)=>[e.date,e.type,normalizeTitle(e.title),e.amountMinor].join('|')

export function previewExistingChanges(rows:SourceRow[],ws:Workspace,existing:Entry[],operation:ExistingCsvMode):ImportRow[]{
 const deleting=operation==='delete'
 const known=new Map(existing.map(entry=>[entry.id,entry]))
 const existingFingerprints=new Set(deleting?[]:existing.map(fingerprint))
 const ids=new Set<string>(),duplicateIds=new Set<string>()
 for(const row of rows){
  if(ids.has(row.sourceId))duplicateIds.add(row.sourceId)
  ids.add(row.sourceId)
 }
 const proposed=new Map<string,number>()
 const result=rows.map((source):ImportRow=>{
  const id=source.sourceId,entry=known.get(id)
  const row={source,id,previousAmountMinor:entry?.amountMinor,operation}
  const csv=source.standard
  if(!csv)return {...row,issue:'ใช้ My Money CSV รุ่น 1 เพื่อจับคู่รายการเดิม'}
  if(duplicateIds.has(id))return {...row,issue:'รหัสรายการซ้ำในไฟล์'}
  if(!entry)return {...row,issue:'ไม่พบ transactionId นี้ในบัญชี'}
  if(entry.deletedAt)return {...row,issue:'รายการนี้เคยถูกลบแล้ว'}
  const kind=ws.methods.items.find(method=>method.id===entry.paymentMethodId)?.kind
  if(entry.treatment!=='ordinary'||linked(entry)||entry.originPlanId||kind==='credit'||kind==='paylater'||
     ws.categories.items.some(category=>category.id===entry.categoryId&&category.purpose==='credit'))
   return {...row,issue:'รายการบัตร ผ่อน กู้ หรือยอดชำระที่เชื่อมแผนต้องจัดการจากรายการเดิม'}
  const current=transactionCsvRecord(entry,ws)
  if(csvColumns.some(column=>column!=='จำนวนเงิน (บาท)'&&csv[column]!==current[column]))
   return {...row,issue:deleting?'ข้อมูลในไฟล์ต่างจากรายการเดิม กรุณาส่งออก CSV ใหม่':'ข้อมูลในไฟล์ต่างจากรายการเดิม กรุณาส่งออกใหม่และแก้เฉพาะจำนวนเงิน'}
  try{
   const amountMinor=parseMinor(source.amount)
   if(deleting){
    if(amountMinor!==entry.amountMinor)return {...row,issue:'ยอดในไฟล์ต่างจากยอดปัจจุบัน กรุณาส่งออก CSV ใหม่'}
    return {...row,fields:transactionFields.parse(entry),warning:entry.replacesIncome?'เมื่อลบ เดือนนี้จะกลับไปใช้ยอดรายรับตามแผน':''}
   }
   if(amountMinor===entry.amountMinor)return {...row,alreadyPresent:true,issue:'ยอดตรงกันแล้ว'}
   if(amountMinor<=0)throw Error('จำนวนเงินต้องมากกว่าศูนย์')
   const fields=transactionFields.parse({...entry,amountMinor})
   const key=fingerprint(fields)
   if(existingFingerprints.has(key))return {...row,issue:'ยอดใหม่ทำให้ชื่อ วันที่ ประเภท และยอดตรงกับรายการอื่น'}
   proposed.set(key,(proposed.get(key)??0)+1)
   return {...row,fields}
  }catch(e){return {...row,issue:e instanceof Error?e.message:'จำนวนเงินไม่ถูกต้อง'}}
 })
 if(deleting)return result
 return result.map(row=>row.fields&&(proposed.get(fingerprint(row.fields))??0)>1
  ?{...row,fields:undefined,issue:'ยอดใหม่ซ้ำกับอีกแถวในไฟล์'}:row)
}
function standardFields(source:SourceRow,r:CsvRecord,ws:Workspace,today:string){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(source.sourceId)||/^__.*__$/.test(source.sourceId))throw Error('รหัสรายการไม่ถูกต้อง')
 if(r['ลักษณะกระแสเงินสด']!=='ordinary'||r['รหัสแผน']||r['บัตรเครดิต']||r['วันครบกำหนดบัตร']||r.replacesIncome)
  throw Error('รายการบัตร ผ่อน กู้ หรือเชื่อมกับแผน ใช้ไฟล์สำรอง JSON')
 const type=r['ประเภท']==='รายรับ'?'income':r['ประเภท']==='รายจ่าย'?'expense':null
 const status=source.status==='เสร็จสิ้น'?'settled':source.status==='รอดำเนินการ'?'pending':null
 if(!type||!status)throw Error('ประเภทหรือสถานะไม่ถูกต้อง')
 const category=ws.categories.items.find(c=>c.id===r.categoryId)
 const child=category?.children.find(c=>c.id===r.subcategoryId)
 const method=ws.methods.items.find(m=>m.id===r.paymentMethodId)
 if(!category||category.name!==source.category||category.purpose==='credit'||(child?.name??'')!==r['หมวดหมู่ย่อย'])
  throw Error('หมวดหมู่ไม่ตรงกับการตั้งค่าหรือเป็นหมวดชำระบัตร')
 if((method?.name??'')!==r['วิธีชำระ']||method?.kind==='paylater'||method?.kind==='credit')throw Error('วิธีชำระไม่ตรงหรือเป็นบัตร/Pay Later')
 const trip=ws.trips.items.find(t=>t.id===source.tripId)
 if(source.tripId&&(type==='income'||trip?.name!==source.tripName||(trip?.startDate??'')!==source.tripStartDate))throw Error('ข้อมูลทริปไม่ตรงกัน')
 if(r.slipTime&&!r.slipHash||r.slipHash&&status!=='settled')throw Error('ข้อมูลสลิปไม่ครบหรือสถานะไม่ถูกต้อง')
 const fields=makeFields({type,status,date:isoDate.parse(source.date),title:source.title,amountMinor:parseMinor(source.amount),
  categoryId:r.categoryId,subcategoryId:r.subcategoryId||null,paymentMethodId:r.paymentMethodId||null,
  treatment:'ordinary',note:source.note,tripId:r.tripId||null},ws,undefined,today)
 return transactionFields.parse({...fields,...(r.slipHash?{slipHash:r.slipHash}:{}),...(r.slipTime?{slipTime:r.slipTime}:{})})
}
export function suggestedMapping(rows:SourceRow[],ws:Workspace):Record<string,string>{
 const active=ws.categories.items.filter(c=>c.type==='expense'&&!c.archived&&c.purpose!=='credit')
 return Object.fromEntries([...new Set(rows.map(r=>r.category))].map(name=>[name,active.find(c=>normalizeTitle(c.name)===normalizeTitle(name))?.id??'']))
}
export async function previewImport(rows:SourceRow[],mapping:Record<string,string>,ws:Workspace,existing:Entry[],today=bangkokToday()):Promise<ImportRow[]>{
 const importWorkspace=withImportedTrips(ws,rows)
 const known=new Map(existing.map(e=>[e.id,e])),seen=new Set<string>(),matches=new Map<string,(string|null)[]>()
 const hashes=new Set(existing.flatMap(e=>e.slipHash?[e.slipHash]:[]))
 const ids=new Map<string,SourceRow>(),duplicates=new Set<string>(),fileHashes=new Set<string>()
 for(const r of rows){
  const first=ids.get(r.sourceId)
  // Identical legacy rows are collapsed below. Conflicting rows have no safe first winner.
  if(first&&(r.standard||canonical({...first,row:r.row})!==canonical(r)))duplicates.add(r.sourceId)
  ids.set(r.sourceId,r)
  const hash=r.standard?.slipHash
  if(hash){
   if(fileHashes.has(hash))hashes.add(hash)
   fileHashes.add(hash)
  }
 }
 for(const e of existing){const key=fingerprint(e);matches.set(key,[...(matches.get(key)??[]),e.importKey])}
 return Promise.all(rows.map(async (source):Promise<ImportRow>=>{
  try{
   if(duplicates.has(source.sourceId))return {source,id:source.sourceId,issue:'รหัสรายการซ้ำในไฟล์'}
   if(source.standard){
    const id=source.sourceId,old=known.get(id)
    if(old?.deletedAt)return {source,id,issue:'รายการนี้เคยถูกลบแล้ว'}
    const fields=standardFields(source,source.standard,importWorkspace,today)
    if(old){
     const same=Object.entries(fields).every(([k,v])=>k==='importKey'||(old[k as keyof Entry]??null)===(v??null))
      &&!old.replacesIncome&&old.slipHash===fields.slipHash&&old.slipTime===fields.slipTime
     return {source,id,alreadyPresent:same,issue:same?'มีรายการนี้แล้ว':'รหัสเดิมแต่ข้อมูลต่างกัน ไม่เขียนทับ'}
    }
    return {source,id,fields}
   }
   if(!source.sourceId||source.sourceId.length>300||/[,;\s]/.test(source.sourceId))throw Error('รหัสต้นทางว่างหรือหลายรายการ — ตรวจเอง')
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('trip-v1:'+source.sourceId))
   const id='import-'+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
   if(known.has(id))return {source,id,alreadyPresent:true,issue:'มีรหัสต้นทางแล้ว (รวมรายการลบ)'}
   if(/บัตรเครดิต|สินเชื่อ|ผ่อน|หนี้/i.test(source.category))return {source,id,issue:'หมวดบัตร/หนี้ — จัดการแยกจากการนำเข้าเงินสด'}
   if(!mapping[source.category])return {source,id,issue:'ยังไม่เลือกหมวด / ข้าม'}
   const date=dateFrom(source.date),status=source.status==='จ่ายแล้ว'?'settled':source.status==='ยังไม่จ่าย'?'pending':null
   if(!status||status==='settled'&&date>today)throw Error('สถานะหรือวันที่ต้องตรวจเอง')
   if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(source.amount))throw Error('จำนวนเงินไม่ถูกต้อง')
   const fields=makeFields({type:'expense',title:source.title,date,amountMinor:parseMinor(source.amount.replace(/,/g,'')),categoryId:mapping[source.category],subcategoryId:null,paymentMethodId:null,status,treatment:'ordinary',note:source.note,tripId:source.tripId||null},importWorkspace,undefined,today)
   fields.importKey='trip-v1:'+source.sourceId
   return {source,id,fields}
  }catch(e){return {source,id:source.standard?source.sourceId:'row-'+source.row,issue:e instanceof Error?e.message:'ข้อมูลไม่ถูกต้อง'}}
 })).then(results=>results.map(r=>{
  if(!r.fields)return r
  if(r.fields.slipHash){
   if(hashes.has(r.fields.slipHash))return {...r,fields:undefined,issue:'เลขอ้างอิงสลิปซ้ำ'}
   hashes.add(r.fields.slipHash)
  }
  const key=fingerprint(r.fields)
  const matchesForKey=matches.get(key)??[]
  const sameFingerprintAllowed=r.source.allowSameFingerprint&&matchesForKey.every(k=>k?.startsWith('trip-v1:')&&k!==r.fields!.importKey)
  if(seen.has(r.id)||matchesForKey.length&&!sameFingerprintAllowed)return {...r,fields:undefined,issue:'อาจซ้ำกับรายการเดิมหรือแถวในไฟล์ — ข้ามเพื่อตรวจเอง'}
  seen.add(r.id);matches.set(key,[...matchesForKey,r.fields.importKey])
  return r.source.allowSameFingerprint?{...r,warning:'ชื่อ/วันที่/ยอดตรงกัน แต่รหัสต้นทางต่างกัน — ตรวจว่าเป็นคนละรายการ'}:r
 }))
}
