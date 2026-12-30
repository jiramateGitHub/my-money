import { describe,it,expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { seedWorkspace } from '../settings/schema'
import { csvText,makeFields } from '../transactions/domain'
import type { Entry } from '../transactions/domain'
import { auditNew,emptyPlanning } from '../planning/domain'
import { parseCsv,tripRows,previewImport,previewExistingChanges,parseBackup,serializeBackup,canonical,backupRows,validateBackup,suggestedMapping } from './domain'
import type { Backup,SourceRow } from './domain'
import { restorePreview } from './repository'
const today='2026-12-10',ws=seedWorkspace('2026-12')
const source:SourceRow={row:9,sourceId:'test-1',date:'10/12/2569',title:'QA_TEST meal',category:'อาหาร',status:'จ่ายแล้ว',amount:'1,250.50',note:'test'}
function row(id='one',changes:Partial<Entry>={}):Entry{
 return {...auditNew(),...makeFields({type:'expense',title:'QA_TEST',date:'2026-12-09',amountMinor:100,categoryId:'food',subcategoryId:null,paymentMethodId:null,status:'settled',treatment:'ordinary',note:''},ws,undefined,today),id,deletedAt:null,...changes}
}
function backup(transactions:Entry[]=[]):Backup{return {format:'my-money-backup',schemaVersion:1,exportedAt:'2026-12-10T00:00:00.000Z',workspace:ws,planning:{...emptyPlanning(),financeHistory:[],paylaterBills:[]},transactions,scenarios:[]}}
const csv='\uFEFFtitle\r\nnotes\r\nวันที่,รายการ,หมวดหมู่,สถานะ,จำนวนเงิน,transactionIds,หมายเหตุ\r\n10/12/2569,"QA, meal",อาหาร,จ่ายแล้ว,"1,250.50",test-1,"line 1\nline ""2"""'
describe('private Excel CSV import',()=>{
 it('parses BOM, metadata, quotes, embedded line breaks and header',()=>{const [r]=tripRows(csv);expect(r.title).toBe('QA, meal');expect(r.note).toBe('line 1\nline "2"');expect(r.sourceId).toBe('test-1')})
 it('rejects a wrong sheet and malformed quotes',()=>{expect(()=>tripRows('month,total\n2026-12,12')).toThrow();expect(()=>parseCsv('"unclosed')).toThrow()})
 it('normalizes Buddhist date, currency and stable identity',async()=>{const [a]=await previewImport([source],{'อาหาร':'food'},ws,[],today);const [b]=await previewImport([{...source,title:'edited'}],{'อาหาร':'food'},ws,[],today);expect(a.fields?.amountMinor).toBe(125050);expect(a.fields?.date).toBe(today);expect(a.id).toBe(b.id)})
 it('accepts Excel serial dates',async()=>{const [r]=await previewImport([{...source,date:'46000'}],{'อาหาร':'food'},ws,[],today);expect(r.fields?.date).toBe('2025-12-09')})
 it('rejects invalid amount, date, missing ID, unknown status, future settled, card categories',async()=>{const rows=[{...source,amount:'1,2'},{...source,date:'31/02/2026'},{...source,sourceId:''},{...source,status:'unknown'},{...source,date:'2027-01-01'},{...source,category:'บัตรเครดิต'}];const r=await previewImport(rows,{'อาหาร':'food','บัตรเครดิต':'food'},ws,[],today);expect(r.every(r=>!r.fields&&r.issue)).toBe(true)})
 it('requires explicit mapping and accepts known pending',async()=>{expect((await previewImport([source],{},ws,[],today))[0].fields).toBeUndefined();const r=await previewImport([{...source,status:'ยังไม่จ่าย',date:'2027-01-01'}],{'อาหาร':'food'},ws,[],today);expect(r[0].fields?.planningRelevant).toBe(true)})
 it('skips source reimport even if deleted or changed',async()=>{const [r]=await previewImport([source],{'อาหาร':'food'},ws,[],today);const e=row(r.id,{...r.fields,deletedAt:Timestamp.now(),planningRelevant:false});expect((await previewImport([{...source,amount:'2'}],{'อาหาร':'food'},ws,[e],today))[0].fields).toBeUndefined()})
 it('skips ambiguous matching and duplicate rows',async()=>{const e=row('other',{date:today,title:source.title,amountMinor:125050});expect((await previewImport([source],{'อาหาร':'food'},ws,[e],today))[0].fields).toBeUndefined();const r=await previewImport([source,{...source,row:10,sourceId:'test-2'}],{'อาหาร':'food'},ws,[],today);expect(r.filter(r=>r.fields)).toHaveLength(1)})
})
describe('My Money transactions CSV v1',()=>{
 it('rejects both competing rows regardless of file order',async()=>{
  const a=row('tea',{slipHash:'a'.repeat(64)})
  const b=row('other',{slipHash:a.slipHash,amountMinor:999})
  const native=tripRows(csvText([a,b],ws))
  const legacy=[source,{...source,row:10,amount:'99.00'}]
  for(const input of [native,legacy]){
   for(const rows of [input,[...input].reverse()]){
    const result=await previewImport(rows,{'อาหาร':'food'},ws,[],today)
    expect(result.every(r=>!r.fields&&r.issue?.includes('ซ้ำ'))).toBe(true)
   }
  }
 })
 const csv=csvText([row()],ws)
 it('requires version, complete headers and complete rows',()=>{
  expect(()=>tripRows(csv.replace('transactions-v1','transactions-v2'))).toThrow('เวอร์ชัน')
  expect(()=>tripRows(csv.replace('"transactionId",',''))).toThrow('หัวตาราง')
  expect(()=>tripRows(csv.replace('"transactionId"','"categoryId"'))).toThrow('หัวตาราง')
  expect(()=>tripRows(csv+',')).toThrow('คอลัมน์')
 })
 it('rejects conflicts, deleted IDs, identical duplicates, duplicate hashes and ambiguous matches',async()=>{
  const current=row('one',{slipHash:'c'.repeat(64)})
  const check=async (entries:Entry[],known:Entry[])=>previewImport(tripRows(csvText(entries,ws)),{},ws,known,today)
  const [same]=await check([current],[current])
  expect(same.alreadyPresent).toBe(true)
  const [changed]=await check([current],[{...current,amountMinor:999}])
  expect(changed.issue).toContain('ไม่เขียนทับ')
  const [deleted]=await check([current],[{...current,deletedAt:Timestamp.now()}])
  expect(deleted.issue).toContain('ลบ')
  const [slip]=await check([current],[{...current,id:'other',title:'different'}])
  expect(slip.issue).toContain('สลิปซ้ำ')
  expect((await check([current,current],[])).every(r=>!r.fields)).toBe(true)
  expect((await check([current],[row('other')]))[0].fields).toBeUndefined()
 })
 it('preserves exact cents, formula-like text and subcategories, fails closed on edited metadata',async()=>{
  const data=seedWorkspace('2026-12')
  data.categories.items.find(c=>c.id==='food')!.children.push({id:'tea',name:'ชา',archived:false,sortOrder:0})
  const original=row('tea',{title:'@ชา',subcategoryId:'tea',note:"'หมายเหตุ",amountMinor:1234567})
  const text=csvText([original],data)
  const preview=async(s:string)=>(await previewImport(tripRows(s),{},data,[],today))[0]
  expect((await preview(text)).fields).toMatchObject({title:'@ชา',subcategoryId:'tea',note:"'หมายเหตุ",amountMinor:1234567})
  for(const invalid of [text.replace('12345.67','12345.678'),text.replace('"ชา"','"อื่น"'),text.replace('"food"','"home"'),text.replace('"รายจ่าย"','"รายรับ"'),text.replace('2026-12-09','2027-01-01')]){
   expect((await preview(invalid)).fields).toBeUndefined()
  }
 })
})
describe('backup / non-destructive restore',()=>{
 it('roundtrips Timestamp nanoseconds and deleted history',()=>{const b=backup([row('one',{createdAt:new Timestamp(123,456789123),deletedAt:Timestamp.now()})]);expect(canonical(parseBackup(serializeBackup(b)))).toBe(canonical(b))})
 it('rejects schema mismatch and broken references',()=>{expect(()=>parseBackup(serializeBackup({...backup(),schemaVersion:2} as unknown as Backup))).toThrow();expect(()=>validateBackup(backup([row('one',{categoryId:'missing'})]),today)).toThrow();expect(()=>validateBackup(backup([row('one',{occurrenceId:'missing',planningRelevant:true})]),today)).toThrow()})
 it('rejects duplicate document IDs',()=>expect(()=>validateBackup(backup([row('one'),row('one')]),today)).toThrow())
 it('restores only missing docs, allows identical retry',()=>{const b=backup([row()]);expect(restorePreview(b,backup()).map(r=>r.path)).toEqual(['transactions/one']);expect(restorePreview(b,b)).toEqual([])})
 it('rejects conflicting and extraneous target documents',()=>{const e=row();expect(()=>restorePreview(backup([e]),backup([{...e,amountMinor:2}]))).toThrow();expect(()=>restorePreview(backup(),backup([e]))).toThrow()})
 it('allows changed config only on pristine bootstrap',()=>{const b=backup();b.workspace={...ws,finance:{...ws.finance,salaryMinor:1000}};expect(restorePreview(b,backup()).map(r=>r.path)).toEqual(['configs/finance']);expect(()=>restorePreview(b,backup([row()]))).toThrow()})
 it('does not include duplicate planning entries in serialized backup',()=>{const b=backup();b.planning.entries=[row()];expect(JSON.parse(serializeBackup(b)).planning).not.toHaveProperty('entries');expect(backupRows(b).length).toBe(6)})
 it('reads legacy backups without Pay Later bills or scenarios',()=>{const text=serializeBackup(backup([row()]));const raw=JSON.parse(text);delete raw.planning.paylaterBills;delete raw.scenarios;const parsed=parseBackup(JSON.stringify(raw));expect(parsed.planning.paylaterBills??[]).toEqual([]);expect(parsed.scenarios??[]).toEqual([])})
})
describe('CSV amount updates',()=>{
 it('matches by ID and preserves salary replacement and exact satang',()=>{
  const salary=row('salary-dec',{type:'income',categoryId:'salary',title:'เงินเดือน',amountMinor:3443100,replacesIncome:'salary',planningRelevant:true})
  const [result]=previewExistingChanges(tripRows(csvText([{...salary,amountMinor:3443140}],ws)),ws,[salary],'update')
  expect(result).toMatchObject({id:salary.id,previousAmountMinor:3443100,fields:{amountMinor:3443140,replacesIncome:'salary',planningRelevant:true}})
 })
 it('skips an unchanged amount and rejects altered metadata, missing, deleted and linked targets',()=>{
  const current=row()
  const revised={...current,amountMinor:200}
  const linked=row('linked',{occurrenceId:'plan:1',planId:'plan',planningRelevant:true})
  const cases:[Entry,Entry[],string][]=[
   [current,[current],'ยอดตรงกันแล้ว'],[{...revised,title:'edited'},[current],'แก้เฉพาะจำนวนเงิน'],
   [revised,[],'ไม่พบ transactionId'],[revised,[{...current,deletedAt:Timestamp.now()}],'เคยถูกลบ'],
   [{...linked,amountMinor:200},[linked],'เชื่อมแผน'],[{...current,amountMinor:0},[current],'มากกว่าศูนย์'],
  ]
  for(const [entry,existing,issue] of cases){
   const [result]=previewExistingChanges(tripRows(csvText([entry],ws)),ws,existing,'update')
   expect(result.fields).toBeUndefined()
   expect(result.issue).toContain(issue)
  }
 })
 it('rejects repeated IDs and amount changes that would duplicate another entry',()=>{
  const a=row('a'),b=row('b',{amountMinor:200})
  const nextA={...a,amountMinor:300},nextB={...b,amountMinor:300}
  const check=(entries:Entry[],existing:Entry[])=>previewExistingChanges(tripRows(csvText(entries,ws)),ws,existing,'update')
  expect(check([nextA,nextA],[a]).every(r=>!r.fields&&r.issue?.includes('รหัสรายการซ้ำ'))).toBe(true)
  expect(check([nextA,nextB],[a,b]).every(r=>!r.fields&&r.issue?.includes('อีกแถวในไฟล์'))).toBe(true)
  expect(check([{...a,amountMinor:200}],[a,b])[0].issue).toContain('ตรงกับรายการอื่น')
 })
})
describe('CSV soft delete',()=>{
 it('requires a matching live ID and current amount and skips duplicate or already deleted IDs',()=>{
  const current=row('receipt')
  const preview=(entries:Entry[],existing:Entry[])=>previewExistingChanges(tripRows(csvText(entries,ws)),ws,existing,'delete')
  const [valid]=preview([current],[current])
  expect(valid).toMatchObject({id:current.id,operation:'delete',fields:{amountMinor:100}})
  expect(preview([current],[{...current,amountMinor:200}])[0]).toMatchObject({issue:expect.stringContaining('ยอดปัจจุบัน')})
  expect(preview([current],[{...current,note:'reviewed'}])[0].fields).toBeUndefined()
  expect(preview([current],[row('different')])[0].fields).toBeUndefined()
  expect(preview([current],[{...current,deletedAt:Timestamp.now()}])[0].issue).toContain('เคยถูกลบ')
  expect(preview([current,current],[current]).every(result=>!result.fields&&result.issue?.includes('ซ้ำ'))).toBe(true)
  const linked=row('linked',{planId:'plan',occurrenceId:'plan:1',planningRelevant:true})
  expect(preview([linked],[linked])[0].fields).toBeUndefined()
 })
})
describe('prepared expense import',()=>{
 it('suggests only existing active matching expense categories',()=>{
  expect(suggestedMapping([source,{...source,category:'บัตรเครดิต'},{...source,category:'ไม่ทราบ'}],ws)).toEqual({'อาหาร':'food','บัตรเครดิต':'','ไม่ทราบ':''})
 })
 it('retains explicit distinct-source rows with identical fingerprints and still rejects manual duplicates',async()=>{
  const first={...source,allowSameFingerprint:true},second={...source,row:10,sourceId:'test-2',allowSameFingerprint:true}
  const result=await previewImport([first,second],{'อาหาร':'food'},ws,[],today)
  expect(result.filter(r=>r.fields)).toHaveLength(2)
  expect(result.every(r=>r.warning)).toBe(true)
  const a=row(result[0].id,result[0].fields)
  expect((await previewImport([second],{'อาหาร':'food'},ws,[a],today))[0].fields).toBeDefined()
  expect((await previewImport([first],{'อาหาร':'food'},ws,[a],today))[0].fields).toBeUndefined()
  expect((await previewImport([second],{'อาหาร':'food'},ws,[{...a,id:'manual',importKey:null}],today))[0].fields).toBeUndefined()
  expect((await previewImport([first,{...first,row:11}],{'อาหาร':'food'},ws,[],today)).filter(r=>r.fields)).toHaveLength(1)
 })
 it('rejects inconsistent trip identity and missing backup reference',async()=>{
  const one={...source,tripId:'trip-one',tripName:'QA',tripStartDate:'2026-12-01'}
  await expect(previewImport([one,{...one,sourceId:'other',tripName:'different'}],{'อาหาร':'food'},ws,[],today)).rejects.toThrow()
  const [r]=await previewImport([one],{'อาหาร':'food'},ws,[],today)
  expect(r.fields?.tripId).toBe('trip-one');expect(r.fields?.note).toBe(source.note)
  expect(()=>validateBackup(backup([row('one',r.fields)]),today)).toThrow()
  const b=backup([row('one',r.fields)])
  b.workspace={...ws,trips:{...ws.trips,items:[{id:'trip-one',name:'QA',startDate:'2026-12-01',archived:false}]}}
  expect(canonical(parseBackup(serializeBackup(b)))).toBe(canonical(b))
 })
 it('reads the distinct-record marker and structured trip from prepared CSV',()=>{
  const [r]=tripRows('วันที่,รายการ,หมวดหมู่,สถานะ,จำนวนเงิน,transactionIds,ชื่อทริป,tripId,ยืนยันแยกรายการ\n2026-12-01,QA,อาหาร,จ่ายแล้ว,1.00,id,QA trip,trip-1,ใช่')
  expect(r.allowSameFingerprint).toBe(true);expect(r.note).toBe('');expect(r.tripId).toBe('trip-1');expect(r.tripName).toBe('QA trip')
 })
})
