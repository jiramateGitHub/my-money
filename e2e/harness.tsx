import { SlipDialog } from '../src/features/slips/SlipDialog'
import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import TransactionsPage from '../src/features/transactions/TransactionsPage'
import type { Entry } from '../src/features/transactions/domain'
import DataPanel from '../src/features/data/DataPanel'
import PlanningPage from '../src/features/planning/PlanningPage'
import DashboardPage from '../src/features/overview/DashboardPage'
import ReportsPage from '../src/features/overview/ReportsPage'
import { PlanEditor } from '../src/features/planning/PlanEditor'
import OwnerApp from '../src/app/OwnerApp'
import { guardDraftNavigation } from '../src/components/draftNavigation'
import { HashRouter, MemoryRouter, Routes, Route } from 'react-router-dom'
import '../src/index.css'
import { SettingsPage } from '../src/features/settings/SettingsPage'
import { seedWorkspace } from '../src/features/settings/schema'
import { EntryEditor } from '../src/features/transactions/EntryEditor'
import { PayLaterEditor } from '../src/features/transactions/PayLaterEditor'
import { DebtPanel, UpcomingPanel } from '../src/features/transactions/ObligationPanels'
import { emptyPlanning, buildOccurrences, auditNew, makeSchedule } from '../src/features/planning/domain'
import { WhatIfEditor } from '../src/features/planning/WhatIfEditor'
import { bangkokToday,shiftMonth } from '../src/lib/dates'
import { seedRestored2026 } from './restored2026'

const today=bangkokToday()
const workspace=seedWorkspace(today.slice(0,7))
if(location.search.includes('state=masters')){
  workspace.preferences.forecastMonths=6
  workspace.categories.items.push({...workspace.categories.items.find(c=>c.id==='shopping')!,id:'arch',name:'หมวดที่ซ่อน',archived:true})
  workspace.trips.items=Array.from({length:15},(_,i)=>({id:'trip'+i,name:'ทริป '+(i+1),archived:false,startDate:null}))
  workspace.finance.categoryBudgets={food:0}
}
workspace.methods.items.push(
  {id:'card',name:'บัตรทดสอบ',kind:'credit',provider:'KBank',color:'#6366f1',sortOrder:2,archived:false,card:{limitMinor:null,cutDay:5,payDay:25}},
  {id:'spay',name:'SPayLater',kind:'paylater',provider:'Shopee',color:'#f43f5e',sortOrder:3,archived:false,paylater:{dueDay:15}},
)
workspace.methods.items.push({id:'later',name:'Other Later',kind:'paylater',provider:'Example',color:'#f43f5e',sortOrder:4,archived:false,paylater:{dueDay:12}})
const planning={
  ...emptyPlanning(),
  paylaterBills:[{...auditNew(),id:'spay:2027-01',methodId:'spay',billingMonth:'2027-01',dueDate:'2027-01-15',amountMinor:325000,note:''}],
  plans:[{...auditNew(),id:'phone',kind:'installment' as const,name:'โทรศัพท์',categoryId:'shopping',subcategoryId:null,methodId:'card',provider:'KBank',note:'',status:'active' as const,inactiveFrom:null,terms:makeSchedule({mode:'zero',amount:1200000,principal:null,down:0,count:6,first:'2027-01-10',rateScaled:0,ratePeriod:'year',fee:0,prior:0,debtType:'installment'},today)}],
}

if(new URLSearchParams(location.search).has('longNames')){
  workspace.methods.items.find(method=>method.id==='card')!.name='CreditCard'.repeat(9)
  planning.plans[0].name='Smartphone'.repeat(9)
}
const client=new QueryClient({defaultOptions:{queries:{enabled:false,staleTime:Infinity}}})
const month=today.slice(0,7)
const first=shiftMonth(month,1)+'-10'
const drill=location.search.includes('view=drill')
const phone=planning.plans[0]
client.setQueryData(['uid','test','planningInputs'],drill?{...planning,
  statements:[{...auditNew(),id:'card:'+month,cardId:'card',billingMonth:month,dueDate:today,purchasesMinor:500000,feesMinor:0,openingBalanceMinor:0,carriedFrom:[],minimumMinor:null,plannedPaymentMinor:150000,covered:[],note:''}],
  plans:[{...phone,terms:{...phone.terms,rows:phone.terms.rows.map((r,i)=>({...r,dueDate:shiftMonth(month,i+1)+'-10'}))}}]}:planning)
client.setQueryData(['uid','test','scenarios'],[
  {...auditNew(),name:'ทดลองเงินกู้',kind:'cashAdvance',id:'loan',convertedId:null,payload:{date:today,first,amount:3000000,count:12,mode:'zero',fee:90000,feeSettlement:'withheld',categoryId:'shopping',methodId:'card'}},
  {...auditNew(),name:'เงินกู้เดือนหน้า',kind:'cashAdvance',id:'future',convertedId:null,payload:{date:first,first:shiftMonth(month,2)+'-10',amount:3000000,count:12,mode:'zero',fee:90000,feeSettlement:'withheld',categoryId:'shopping',methodId:'card'}},
  {...auditNew(),name:'โบนัส',kind:'income',id:'bonus',convertedId:null,payload:{date:today,amountMinor:500000,categoryId:'extra'}}
])
for(let i=-24;i<=12;i++)client.setQueryData(['uid','test','transactions',shiftMonth(month,i)],[])
const historyData={
  ...planning,
  paylaterBills:[{...planning.paylaterBills[0],id:'spay:'+month,dueDate:today,billingMonth:month}],
  entries:[{...auditNew(),id:'paid',title:'ยอดที่จ่ายแล้ว',type:'expense' as const,status:'settled' as const,date:today,month,amountMinor:325000,categoryId:'other',subcategoryId:null,paymentMethodId:'cash',treatment:'ordinary' as const,occurrenceId:'spay:'+month,planId:null,statementId:null,cardId:null,billingMonth:null,cardDue:null,deletedAt:null,importKey:null,note:'',planningRelevant:true}],
  statements:[{...auditNew(),id:'card:'+month,cardId:'card',billingMonth:month,dueDate:today,purchasesMinor:60000,feesMinor:0,openingBalanceMinor:0,covered:[],carriedFrom:[],note:'',minimumMinor:null,plannedPaymentMinor:null}]
}
const calendar=location.search.includes('view=calendar')
const state=new URLSearchParams(location.search).get('state')
const titleHistory:Entry[]=state==='title-history'?[{
  ...historyData.entries[0],id:'usual-lunch',title:'ร้านข้าวประจำ',occurrenceId:null,planningRelevant:false,
},{
  ...historyData.entries[0],id:'usual-lunch-again',title:'ร้านข้าวประจำ',occurrenceId:null,planningRelevant:false,
},{
  ...historyData.entries[0],id:'coffee',title:'ร้านกาแฟ',occurrenceId:null,planningRelevant:false,
}]:[]
if(state==='observe-ledger'){
  client.getQueryCache().subscribe(event=>{
    if(event.query.queryKey[2]==='transactions'&&(event.type==='observerAdded'||event.type==='observerRemoved')){
      document.body.dataset.ledgerObservers=String(event.query.getObserversCount())
    }
  })
}
const planKey=['uid','test','planningInputs']
if(state==='cash-review'){
  workspace.finance.openingCashMinor=1000000
  workspace.finance.livingMinor=10000
  const expense:Entry={...historyData.entries[0],occurrenceId:null,planningRelevant:false,amountMinor:15000}
  client.setQueryData(['uid','test','transactions',month],[expense])
  client.setQueryData(planKey,{...emptyPlanning(),paylaterBills:[{...historyData.paylaterBills[0],dueDate:month+'-01'}]})
}
if(state==='loading')client.removeQueries({queryKey:planKey})
if(state==='empty'){
  client.setQueryData(planKey,emptyPlanning())
  client.setQueryData(['uid','test','scenarios'],[])
}
if(state==='invalid'){
  const statement={...historyData.statements[0],covered:[{occurrenceId:'missing:1',amountMinor:100}]}
  client.setQueryData(planKey,{...planning,statements:[statement]})
}
if(state==='offline'||state==='scenario-error'||state==='month-error'){
  const queryKey=state==='offline'?planKey:state==='scenario-error'?['uid','test','scenarios']:['uid','test','transactions',month]
  client.getQueryCache().find({queryKey})!.setState({status:'error',error:Object.assign(new Error('timeout'),{code:'deadline-exceeded'})})
}
const csvReports=location.search.includes('view=csv-reports')
if(calendar||csvReports){
  const base={...historyData.entries[0],occurrenceId:null}
  client.setQueryData(['uid','test','transactions',month],[
    historyData.entries[0],
    {...base,id:'salary',title:'เงินเดือน',type:'income',categoryId:'salary',amountMinor:3200050},
    {...base,id:'credit',title:'ซื้อด้วยบัตร',treatment:'cardPurchase',amountMinor:990000},
    {...base,id:'later',title:'ค่าน้ำ',status:'pending',amountMinor:50000},
  ])
}
if(new URLSearchParams(location.search).has('restored2026'))seedRestored2026(client,workspace,today)
const contract={...planning.plans[0],terms:{...planning.plans[0].terms,originTransactionId:'buy',feeSettlement:'withheld' as const,explicitFeeMinor:50000}}
function Harness(){
  const view=new URLSearchParams(location.search).get('view')??'expense'
  const [notice,setNotice]=useState('')
  const [saveAttempts,setSaveAttempts]=useState(0)
  async function saveExpense(){
    if(state==='retry-save'){
      setSaveAttempts(n=>n+1)
      if(!saveAttempts){
        await new Promise<void>(resolve=>window.addEventListener('finish-test-save',()=>resolve(),{once:true}))
        throw Object.assign(new Error(),{code:'unavailable'})
      }
    }
    setNotice('บันทึกรายจ่ายจำลอง')
  }
  const updateFixture=location.search.includes('update=1')
  const [committed,setCommitted]=useState<Entry[]>(()=>updateFixture?[1,2].map((index):Entry=>({
    ...historyData.entries[0],id:'salary-'+index,title:'เงินเดือน',type:'income',categoryId:'salary',paymentMethodId:null,
    date:'2025-0'+index+'-28',month:'2025-0'+index,amountMinor:index===1?3200050:3400000,
    occurrenceId:null,replacesIncome:'salary',planningRelevant:true,
  })):[])
  const events=useMemo(()=>buildOccurrences(planning,workspace,today),[ ])
  return <main className="page-content">
    <p className="small muted">ชุดทดสอบแยก ไม่เชื่อมบัญชีจริง</p>
    {view==='settings'&&<SettingsPage uid="test" accountEmail="demo@example.invalid" data={workspace} refreshedAt={Date.now()} refresh={()=>{}} refreshing={state==='refreshing'}/>}
    {view==='slips'&&!notice&&<SlipDialog uid="test" workspace={workspace} events={[...events.values()]} history={titleHistory}
      check={async()=>({duplicate:false,matches:[]})} close={()=>{}}
      link={async()=>setNotice('linked')} pay={async()=>setNotice('paid')}
      save={async change=>setNotice('saved '+change.fields.amountMinor+' '+change.fields.date)}/>}
    {notice&&<p role="status">{notice}</p>}
    {view==='rename'&&<PlanEditor workspace={workspace} original={contract} onClose={()=>{}} save={async plan=>{
      if(plan.kind==='installment')setNotice(plan.name+' '+plan.terms.rows.reduce((s,row)=>s+row.amountMinor,0))
    }}/>}
    {(view==='transactions'||view==='income'||calendar)&&<TransactionsPage uid="test" workspace={workspace}/>}
    {drill&&<Routes><Route path="/planning" element={<PlanningPage uid="test" workspace={workspace}/>}/><Route path="/transactions" element={<TransactionsPage uid="test" workspace={workspace}/>}/></Routes>}
    {view==='planning'&&<PlanningPage uid="test" workspace={workspace}/>}
    {view==='dashboard'&&<Routes>
      <Route path="/" element={<DashboardPage uid="test" workspace={workspace}/>}/>
      <Route path="/transactions" element={<TransactionsPage uid="test" workspace={workspace}/>}/>
    </Routes>}
    {(view==='reports'||csvReports)&&<ReportsPage uid="test" workspace={workspace}/>}
    {view==='csv-import'&&<DataPanel uid="test" workspace={workspace} operations={{
      readBackup:async()=>({format:'my-money-backup',schemaVersion:1,exportedAt:new Date().toISOString(),workspace,planning:emptyPlanning(),transactions:committed}),
      loadMonth:async()=>updateFixture?committed:[historyData.entries[0]],
      importRows:async(_,rows)=>{
        if(location.search.includes('interrupt=1')&&!committed.length){
          const first=rows[0]
          setCommitted([{...first.fields!,...auditNew(),id:first.id,deletedAt:null}])
          throw Error('จำลองการเชื่อมต่อหลุด')
        }
        setNotice('บันทึกจำลอง '+rows.length)
        return rows.length
      },
      applyExistingChanges:async(_,mode,rows)=>{
        const amounts=new Map(rows.map(row=>[row.id,row.fields!.amountMinor]))
        setCommitted(entries=>entries.map(entry=>{
          const amountMinor=amounts.get(entry.id)
          if(amountMinor===undefined)return entry
          return mode==='delete'?{...entry,deletedAt:auditNew().updatedAt,planningRelevant:false}:{...entry,amountMinor}
        }))
        setNotice((mode==='delete'?'ลบจำลอง ':'อัปเดตจำลอง ')+rows.length)
        return rows.length
      },
      restoreBackup:async()=>{setNotice('กู้คืนจำลอง');return 1},
    }}/>}
    {state==='retry-save'&&<output data-testid="save-attempts">{saveAttempts}</output>}
    {view==='expense'&&!(state==='retry-save'&&notice)&&<EntryEditor workspace={workspace} history={titleHistory} type="expense" lastExpenseTripId={null} planning={planning} onClose={()=>setNotice(current=>state==='retry-save'&&current?current:'ปิดฟอร์ม')} save={saveExpense} saveMany={async()=>{}} saveOrigin={async()=>{setNotice('บันทึกผ่อนจำลอง')}} savePayLater={async()=>{setNotice('บันทึก Pay Later จำลอง')}} loadHistory={()=>{}} historyLoading={false} historyMessage=""/>}
    {view==='paylater'&&<PayLaterEditor workspace={workspace} data={planning} methodId="spay" onClose={()=>setNotice('ปิด Pay Later')} save={async(_id,rows)=>{setNotice('บันทึก '+rows.length+' เดือน')}}/>}
    {view==='history'&&<UpcomingPanel uid="test" workspace={workspace} data={historyData} events={buildOccurrences(historyData,workspace,today)} month={month} onMonth={()=>{}} save={async cmd=>{if(cmd.kind==='payment')setNotice('จ่ายจำลอง '+cmd.amount);if(cmd.kind==='statement')setNotice(cmd.remove?'ลบบิลจำลอง':'แก้บิลจำลอง')}} busy={false}/>}
    {view==='due'&&<UpcomingPanel uid="test" workspace={workspace} data={planning} events={events} month={today.slice(0,7)} onMonth={()=>{}} save={async()=>{}} busy={false}/>}
    {view==='debt'&&<DebtPanel workspace={workspace} data={planning} events={events} save={async()=>{}}/>}
    {view==='whatif'&&<WhatIfEditor workspace={workspace} planning={planning} onClose={()=>setNotice('ปิดทดลองแผน')} onScenario={scenario=>setNotice('จำลอง '+scenario.name)}/>}
  </main>
}

const shell=new URLSearchParams(location.search).get('view')==='shell'
if(shell){
  client.setQueryData(['uid','test','workspace'],workspace)
  window.addEventListener('popstate',guardDraftNavigation,true)
}
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}>{shell?<HashRouter><OwnerApp uid="test" accountEmail="demonstration.user@account.example.invalid"/></HashRouter>:<MemoryRouter initialEntries={[location.search.includes('view=dashboard')?'/':drill?'/planning':calendar?'/transactions':location.search.includes('view=income')?'/transactions?add=income&convert=bonus':'/transactions?tab=debt']}><Harness/></MemoryRouter>}</QueryClientProvider></StrictMode>)
