import { Timestamp } from 'firebase/firestore'
import { z } from 'zod'
import { parseWorkspace,financeSchema,schemas,tripSchema } from '../settings/schema'
import type { Workspace,WorkspaceKey } from '../settings/schema'
import { transactionSchema,makeFields,isoDate,normalizeTitle } from '../transactions/domain'
import type { Entry,EntryFields } from '../transactions/domain'
import { planSchema,statementSchema,adjustmentSchema,buildOccurrences,statementTotal,paylaterBillSchema,paylaterBillsOf,scenarioSchema } from '../planning/domain'
import type { PlanningData,Scenario } from '../planning/domain'
import { parseMinor } from '../../lib/money'
import { bangkokToday } from '../../lib/dates'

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
export const maxDataBytes=20*1024*1024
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
export type SourceRow={row:number;sourceId:string;date:string;title:string;category:string;status:string;amount:string;note:string;tripId?:string;tripName?:string;tripStartDate?:string;allowSameFingerprint?:boolean}
export function tripRows(csv:string):SourceRow[]{
 const rows=parseCsv(csv)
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
export type ImportRow={source:SourceRow;id:string;fields?:EntryFields;issue?:string;warning?:string}
export const fingerprint=(e:Pick<EntryFields,'date'|'type'|'title'|'amountMinor'>)=>[e.date,e.type,normalizeTitle(e.title),e.amountMinor].join('|')
export function suggestedMapping(rows:SourceRow[],ws:Workspace):Record<string,string>{
 const active=ws.categories.items.filter(c=>c.type==='expense'&&!c.archived&&c.purpose!=='credit')
 return Object.fromEntries([...new Set(rows.map(r=>r.category))].map(name=>[name,active.find(c=>normalizeTitle(c.name)===normalizeTitle(name))?.id??'']))
}
export async function previewImport(rows:SourceRow[],mapping:Record<string,string>,ws:Workspace,existing:Entry[],today=bangkokToday()):Promise<ImportRow[]>{
 const importWorkspace=withImportedTrips(ws,rows)
 const known=new Map(existing.map(e=>[e.id,e])),seen=new Set<string>(),matches=new Map<string,(string|null)[]>()
 for(const e of existing){const key=fingerprint(e);matches.set(key,[...(matches.get(key)??[]),e.importKey])}
 return Promise.all(rows.map(async source=>{
  try{
   if(!source.sourceId||source.sourceId.length>300||/[,;\s]/.test(source.sourceId))throw Error('รหัสต้นทางว่างหรือหลายรายการ — ตรวจเอง')
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('trip-v1:'+source.sourceId))
   const id='import-'+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
   if(known.has(id))return {source,id,issue:'มีรหัสต้นทางแล้ว (รวมรายการลบ)'}
   if(/บัตรเครดิต|สินเชื่อ|ผ่อน|หนี้/i.test(source.category))return {source,id,issue:'หมวดบัตร/หนี้ — จัดการแยกจากการนำเข้าเงินสด'}
   if(!mapping[source.category])return {source,id,issue:'ยังไม่เลือกหมวด / ข้าม'}
   const date=dateFrom(source.date),status=source.status==='จ่ายแล้ว'?'settled':source.status==='ยังไม่จ่าย'?'pending':null
   if(!status||status==='settled'&&date>today)throw Error('สถานะหรือวันที่ต้องตรวจเอง')
   if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(source.amount))throw Error('จำนวนเงินไม่ถูกต้อง')
   const fields=makeFields({type:'expense',title:source.title,date,amountMinor:parseMinor(source.amount.replace(/,/g,'')),categoryId:mapping[source.category],subcategoryId:null,paymentMethodId:null,status,treatment:'ordinary',note:source.note,tripId:source.tripId||null},importWorkspace,undefined,today)
   fields.importKey='trip-v1:'+source.sourceId
   return {source,id,fields}
  }catch(e){return {source,id:'row-'+source.row,issue:e instanceof Error?e.message:'ข้อมูลไม่ถูกต้อง'}}
 })).then(results=>results.map(r=>{
  if(!r.fields)return r
  const key=fingerprint(r.fields)
  const matchesForKey=matches.get(key)??[]
  const sameFingerprintAllowed=r.source.allowSameFingerprint&&matchesForKey.every(k=>k?.startsWith('trip-v1:')&&k!==r.fields!.importKey)
  if(seen.has(r.id)||matchesForKey.length&&!sameFingerprintAllowed)return {...r,fields:undefined,issue:'อาจซ้ำกับรายการเดิมหรือแถวในไฟล์ — ข้ามเพื่อตรวจเอง'}
  seen.add(r.id);matches.set(key,[...matchesForKey,r.fields.importKey])
  return r.source.allowSameFingerprint?{...r,warning:'ชื่อ/วันที่/ยอดตรงกัน แต่รหัสต้นทางต่างกัน — ตรวจว่าเป็นคนละรายการ'}:r
 }))
}
