import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { spawn } from 'node:child_process'
import { createServer as tcpServer, connect } from 'node:net'
import { mkdir, mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'

const host='127.0.0.1'
const cache=resolve('node_modules/.cache/money-emulator')
const jar=process.env.FIRESTORE_EMULATOR_JAR||resolve(cache,'cloud-firestore-emulator-v1.22.0.jar')
const portable=resolve(cache,'jdk-21.0.13.1+2-jre/bin/java.exe')
const java=process.env.JAVA_HOME?resolve(process.env.JAVA_HOME,'bin',process.platform==='win32'?'java.exe':'java'):
 process.platform==='win32'&&existsSync(portable)?portable:'java'
const project='demo-my-money'
const rules=await readFile('firestore.rules','utf8')
const localRules=rules.replace(/uid in \[[^\]]+\]/,"uid in ['qa-source','qa-target']")
assert.notEqual(localRules,rules,'Expected explicit owner allowlist')
await mkdir(cache,{recursive:true})
const folder=await mkdtemp(resolve(cache,'test-'))
const rulesFile=resolve(folder,'firestore.rules')
await writeFile(rulesFile,localRules)
const tcp=tcpServer()
await new Promise((ok,fail)=>tcp.once('error',fail).listen(0,host,ok))
const port=tcp.address().port
await new Promise(ok=>tcp.close(ok))
const emulator=spawn(java,['-jar',jar,'--host',host,'--port',String(port),'--project_id',project,'--single_project_mode','--rules',rulesFile],{windowsHide:true,stdio:['ignore','pipe','pipe']})
let startup='',server,browser
const stopped=new Promise(done=>{
 emulator.once('error',error=>{startup+=error.message;done()})
 emulator.once('exit',()=>done())
})
for(const pipe of [emulator.stdout,emulator.stderr])pipe.on('data',s=>{startup=(startup+s).slice(-1500)})
const errors=[]
try{
 let ready=false
 for(let i=0;i<150&&!ready;i++){
  if(emulator.exitCode!==null||!emulator.pid)break
  await wait(200)
  ready=await new Promise(ok=>{
   const socket=connect(port,host,()=>{socket.destroy();ok(true)})
   socket.on('error',()=>ok(false))
  })
 }
 if(!ready)throw Error('Cannot start Firestore emulator: '+startup)
 console.log('Local Firestore ready on '+host+':'+port)
 server=await createServer({
  configFile:false,envDir:false,plugins:[react()],server:{host,port:0,hmr:false},
  resolve:{alias:[{find:/^\.\/firebase$/,replacement:resolve('e2e/emulator/client.ts')}]},
  define:{__LOCAL_EMULATOR_PORT__:String(port)},cacheDir:resolve(cache,'vite'),
  optimizeDeps:{entries:['e2e/emulator/index.html']},
 })
 await server.listen()
 browser=await chromium.launch()
 const base='http://'+host+':'+server.httpServer.address().port
 const blocked=[]
 async function open(owner){
  const page=await browser.newPage({serviceWorkers:'block'})
  page.setDefaultTimeout(15000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route=>{
   const origin=new URL(route.request().url()).origin
   if(origin===base||origin==='http://'+host+':'+port)return route.continue()
   blocked.push(origin)
   return route.abort()
  })
  await page.goto(base+'/e2e/emulator/index.html?owner='+owner)
  await page.locator('#data-tools').waitFor()
  return page
 }
 const button=(page,name)=>page.getByRole('button',{name,exact:true})
 async function download(page,label){
  const pending=page.waitForEvent('download')
  await button(page,label).click()
  return readFile(await (await pending).path())
 }
 const source=await open('qa-source&seed=1')
 const target=await open('qa-target')
 await source.evaluate(()=>window.qa.rules())
 console.log('PASS isolated owner rules, anonymous and unknown users denied')
 const before=await source.evaluate(()=>window.qa.snapshot())
 assert.equal(before.count,212)
 assert.equal(before.base,955175-40200)
 const file=await download(source,'สำรอง JSON')
 const preview=async()=>{
  await button(target,'กู้คืน JSON').click()
  await target.locator('input[type=file]').setInputFiles({name:'test.backup.json',mimeType:'application/json',buffer:file})
  await button(target,'ตรวจข้อมูลกู้คืน').click()
 }
 await preview()
 await target.getByRole('button',{name:/ไปขั้นยืนยัน/}).click()
 assert.equal(await button(target,'ยืนยันกู้คืน').isDisabled(),true)
 const empty=await download(target,'ดาวน์โหลดข้อมูลสำรองปัจจุบัน')
 assert.equal(JSON.parse(empty).transactions.length,0)
 await target.getByRole('checkbox').check()
 await button(target,'ยืนยันกู้คืน').click()
 await target.getByText(/กู้คืนสำเร็จ/).waitFor()
 await target.reload()
 await target.locator('#data-tools').waitFor()
 const after=await target.evaluate(()=>window.qa.snapshot())
 assert.equal(before.documents===after.documents,true,'Restored documents differ')
 assert.equal(before.metrics===after.metrics,true,'Financial results differ')
 const exported=JSON.parse(await download(target,'สำรอง JSON'))
 const original=JSON.parse(file)
 delete exported.exportedAt
 delete original.exportedAt
 for(const key of new Set([...Object.keys(exported),...Object.keys(original)])){
  assert.ok(isDeepStrictEqual(exported[key],original[key]),'Re-export mismatch in '+key)
 }
 console.log('PASS JSON file + all collections, dashboard, reports, trip, calendar, 12-month forecast',after.count,after.cash,'cashBase',after.base)
 await preview()
 await target.getByText(/ข้อมูลตรงกันแล้ว/).waitFor()
 await button(target,'เสร็จสิ้น').click()
 const result=await target.evaluate(text=>window.qa.interrupt(text),file.toString())
 assert.deepEqual(result,[312,1,313,0])
 console.log('PASS repeated restore and interrupted batch',result)
 const second=await open('qa-target')
 const devices=[target,second]
 await Promise.all(devices.map((p,i)=>p.evaluate(id=>window.qa.prepare(id),'competing-'+i)))
 const race=await Promise.allSettled(devices.map(p=>p.evaluate(()=>window.qa.commit())))
 assert.deepEqual(race.filter(r=>r.status==='fulfilled').map(r=>r.value),[1])
 const loser=race.find(r=>r.status==='rejected')
 assert.match(loser.reason.message,/ตัวอย่าง|เคยบันทึก/)
 const final=await second.evaluate(()=>window.qa.snapshot())
 assert.equal(final.count,314)
 assert.equal(final.cash.cashOut,after.cash.cashOut+101*351+600)
 const csv=Buffer.from(await source.evaluate(()=>window.qa.sampleCsv()))
 async function previewCsv(page){
  await button(page,'นำเข้า CSV').click()
  await page.locator('input[type=file]').setInputFiles({name:'test.csv',mimeType:'text/csv',buffer:csv})
  await button(page,'ตรวจตัวอย่างและรายการซ้ำ').click()
 }
 await previewCsv(second)
 await second.getByText('เลือกนำเข้า 2 จาก 2 แถว').waitFor()
 await second.getByRole('button',{name:/ไปขั้นยืนยัน/}).click()
 await download(second,'ดาวน์โหลดข้อมูลสำรองปัจจุบัน')
 await second.getByRole('checkbox').check()
 await button(second,'ยืนยันนำเข้า').click()
 await second.getByText('นำเข้าสำเร็จ 2 รายการ').waitFor()
 await previewCsv(target)
 await target.getByText('เลือกนำเข้า 0 จาก 2 แถว').waitFor()
 const imported=await target.evaluate(()=>window.qa.snapshot())
 assert.equal(imported.count,316)
 assert.equal(imported.cash.cashIn,final.cash.cashIn+701)
 assert.equal(imported.cash.cashOut,final.cash.cashOut+700)
 const cycle=await target.evaluate(()=>window.qa.expenseCycle())
 assert.deepEqual(cycle,[1000,12345,0].map(delta=>{
  const out=imported.cash.cashOut+delta
  return [out,out,out,out,imported.base-delta]
 }))
 console.log('PASS expense create, edit and soft delete reconcile ledger, dashboard, report and calendar')
 const split=await target.evaluate(()=>window.qa.splitReads())
 assert.equal(split.added,19)
 assert.equal(split.reads.requests,2)
 assert.equal(split.reads.estimatedReads,split.count)
 assert.deepEqual((await target.evaluate(()=>window.qa.snapshot())).cash,imported.cash)
 console.log('PASS 20-way split refreshed one month in two pages, unchanged cash',split)
 console.log('PASS CSV UI saved two rows, second browser skipped both, net change +0.01 THB')
 await button(target,'เสร็จสิ้น').click()
 const updates=Buffer.from(await target.evaluate(()=>window.qa.sampleExistingCsv(12345)))
 await button(target,'อัปเดตยอดจาก CSV').click()
 await target.locator('input[type=file]').setInputFiles({name:'amounts.csv',mimeType:'text/csv',buffer:updates})
 await button(target,'ตรวจยอดเดิมและยอดใหม่').click()
 await target.getByText('เลือกอัปเดต 0 จาก 2 แถว').waitFor()
 await target.getByRole('checkbox',{name:'อัปเดตแถว 2',exact:true}).check()
 await button(target,'ไปขั้นยืนยัน (1)').click()
 const beforeUpdate=JSON.parse(await download(target,'ดาวน์โหลดข้อมูลสำรองปัจจุบัน'))
 await target.getByRole('checkbox').check()
 await button(target,'ยืนยันอัปเดต').click()
 await target.getByText('อัปเดตสำเร็จ 1 รายการ').waitFor()
 await target.reload()
 await target.locator('#data-tools').waitFor()
 const afterUpdate=JSON.parse(await download(target,'สำรอง JSON'))
 const salary=beforeUpdate.transactions.find(entry=>entry.id==='income')
 const updated=afterUpdate.transactions.find(entry=>entry.id==='income')
 assert.equal(updated.replacesIncome,'salary')
 assert.deepEqual(updated,{...salary,amountMinor:salary.amountMinor+12345,revision:salary.revision+1,updatedAt:updated.updatedAt})
 assert.deepEqual(afterUpdate.transactions.filter(entry=>entry.id!=='income'),beforeUpdate.transactions.filter(entry=>entry.id!=='income'))
 console.log('PASS CSV amount update persisted only the selected salary amount and kept its replacement role')
 const matching=Buffer.from(await target.evaluate(()=>window.qa.sampleExistingCsv(0)))
 await button(target,'ลบรายการจาก CSV').click()
 await target.locator('input[type=file]').setInputFiles({name:'entries.csv',mimeType:'text/csv',buffer:matching})
 await button(target,'ตรวจรายการที่จะลบ').click()
 await target.getByText('เลือกลบ 0 จาก 2 แถว').waitFor()
 await target.getByRole('checkbox',{name:'ลบแถว 3',exact:true}).check()
 await button(target,'ไปขั้นยืนยัน (1)').click()
 await download(target,'ดาวน์โหลดข้อมูลสำรองปัจจุบัน')
 await target.getByRole('checkbox').check()
 await button(target,'ยืนยันลบ').click()
 await target.getByText('ลบสำเร็จ 1 รายการ').waitFor()
 const afterDelete=JSON.parse(await download(second,'สำรอง JSON'))
 const originalExpense=afterUpdate.transactions.find(entry=>entry.id==='qa-0001')
 const deleted=afterDelete.transactions.find(entry=>entry.id==='qa-0001')
 assert.ok(deleted.deletedAt)
 assert.deepEqual(deleted,{...originalExpense,deletedAt:deleted.deletedAt,updatedAt:deleted.updatedAt,planningRelevant:false,revision:originalExpense.revision+1})
 assert.deepEqual(afterDelete.transactions.filter(entry=>entry.id!=='qa-0001'),afterUpdate.transactions.filter(entry=>entry.id!=='qa-0001'))
 console.log('PASS CSV soft delete of one selected expense preserved the document and left the unaffirmed salary alone')
 assert.equal((await source.evaluate(()=>window.qa.snapshot())).documents===before.documents,true)
 assert.deepEqual(errors,[])
 assert.deepEqual(blocked,[])
 console.log('PASS two isolated browsers submitted same slip; one write, no external browser requests')
}catch(error){
 console.error(errors)
 for(const ctx of browser?.contexts()??[])for(const page of ctx.pages())console.error(await page.locator('body').innerText({timeout:1500}).then(s=>s.slice(-350)).catch(()=>''))
 throw error
}finally{
 await browser?.close()
 await server?.close()
 emulator.kill()
 await stopped
 await unlink(rulesFile)
 await rmdir(folder)
}
