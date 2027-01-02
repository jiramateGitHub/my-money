import { RefreshButton, LoadingState,LoadFailure } from '../../components/QueryState'
import { CashCalendar, DaySummary, LedgerViewSwitch } from './CashCalendar'
import { calendarMonth } from './calendar'
import { SlipDialog } from '../slips/SlipDialog'
import { linkSlip } from '../slips/repository'
import { ScanLine } from 'lucide-react'
import { PurchaseLink,SplitExpense } from './PurchaseLink'
import { applyPlanningResult } from './refresh'
import { PeriodPresets } from '../../components/PeriodPresets'
import { Fragment, useMemo, useState } from 'react'
import { useQuery, useQueries, useMutation } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { CashSummary } from '../overview/OverviewUI'
import { ChevronLeft, ChevronRight, Download, MoreHorizontal, Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { currentMonth, dateAt, dateLabel, shiftMonth } from '../../lib/dates'
import { dataError, errorCode } from '../../lib/errors'
import { money } from '../../lib/money'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { compareTripsByStartDate,tripLabel } from '../settings/schema'
import type { Workspace } from '../settings/schema'
import { cashTotals, filterEntries, linked, monthsInRange, originated } from './domain'
import { downloadTransactionsCsv } from '../data/files'
import type { Entry, EntryFields, Filters } from './domain'
import { loadMonth, loadTripEntries, saveMonthlyIncome, saveEntry, transactionsKey, tripTransactionsKey } from './repository'
import type { EntryChange } from './repository'
import { EntryEditor } from './EntryEditor'
import { PayLaterEditor } from './PayLaterEditor'
import { UpcomingPanel, DebtPanel } from './ObligationPanels'
import { PlanEditor } from '../planning/PlanEditor'
import { auditNew, buildOccurrences } from '../planning/domain'
import type { Plan } from '../planning/domain'
import { commitPlanning, loadPlanning, planningKey } from '../planning/repository'
import type { OriginCommand, PayLaterRow, PlanningCommand } from '../planning/repository'
import { loadScenarios, scenariosKey } from '../planning/scenarios'
import { bangkokToday } from '../../lib/dates'

const monthRange=(month:string)=>({start:month+'-01',end:dateAt(month,31)})
const defaults=():Filters=>({...monthRange(currentMonth()),search:'',type:'',status:'',categoryId:'',subcategoryId:'',tripId:''})
const isSpecificTrip=(tripId?:string)=>!!tripId&&tripId!==':none'
const pageSize=50
const ledgerTabs=[['all','รายการทั้งหมด'],['due','รอชำระ'],['debt','หนี้และผ่อน']] as const
type Editing={type:Entry['type'];original?:Entry}
export default function TransactionsPage({uid,workspace}:{uid:string;workspace:Workspace}){
  const [params,setParams]=useSearchParams()
  const viewKey='my-money:ledger-view:'+uid
  const [calendar,setCalendar]=useState(()=>{
    if(params.get('view')==='calendar')return true
    try{return localStorage.getItem(viewKey)==='calendar'}catch{return false}
  })
  const [selectedDate,setSelectedDate]=useState('')
  function changeView(next:boolean){
    setCalendar(next)
    setExpandedRow(null)
    setShown(pageSize)
    try{localStorage.setItem(viewKey,next?'calendar':'list')}catch{/* Session only */}
    if(params.has('view')){
      const updated=new URLSearchParams(params)
      updated.delete('view')
      setParams(updated,{replace:true})
    }
  }
  function pickDay(date:string){
    setSelectedDate(date)
    setExpandedRow(null)
    setShown(pageSize)
  }
  const lastExpenseTripKey='my-money:last-expense-trip:'+uid
  const [lastExpenseTripId,setLastExpenseTripId]=useState<string|null>(()=>{
    try{return localStorage.getItem(lastExpenseTripKey)}catch{return null}
  })
  const [travel,setTravel]=useState(false)
  const [filters,setFilters]=useState<Filters>(defaults)
  const [showFilters,setShowFilters]=useState(false)
  const filterCount=[filters.search,filters.tripId,filters.type,filters.status,filters.categoryId,filters.subcategoryId].filter(Boolean).length
  const [range,setRange]=useState(()=>monthRange(currentMonth()))
  const [rangeMode,setRangeMode]=useState<'month'|'custom'>('month')
  const [rangeError,setRangeError]=useState('')
  const [useTripDateRange,setUseTripDateRange]=useState(false)
  const [editing,setEditing]=useState<Editing|null>(null)
  const [deleting,setDeleting]=useState<Entry|null>(null)
  const [historyPrevious,setHistoryPrevious]=useState(false)
  const [shown,setShown]=useState(pageSize)
  const [notice,setNotice]=useState('')
  const [csvError,setCsvError]=useState('')
  const [expandedRow,setExpandedRow]=useState<string|null>(null)
  const location=useLocation()
  const navigate=useNavigate()
  const tab=ledgerTabs.find(([key])=>key===params.get('tab'))?.[0]??'all'
  const monthParam=params.get('month')??''
  const dueMonth=/^[1-9][0-9]{3}-(0[1-9]|1[012])$/.test(monthParam)?monthParam:currentMonth()
  function setTab(key:typeof ledgerTabs[number][0],month=dueMonth){
    const next=new URLSearchParams(params)
    if(key==='all')next.delete('tab')
    else next.set('tab',key)
    if(key==='due')next.set('month',month)
    setParams(next,{replace:true})
  }
  const [slips,setSlips]=useState(false)
  async function attachSlip(hash:string,time:string,entry:Entry){
    await linkSlip(uid,hash,time,entry)
    await Promise.all([transactionsKey(uid,entry.month),
      ...(entry.tripId?[tripTransactionsKey(uid,entry.tripId)]:[]),
      ...(entry.planningRelevant?[planningKey(uid)]:[]),
    ].map(queryKey=>queryClient.invalidateQueries({queryKey,exact:true})))
    setNotice('เชื่อมสลิปกับรายการเดิมแล้ว ไม่มีการเพิ่มยอด')
  }
  const paylaterOpen=params.get('paylater')==='1'
  function closePayLater(){
    const next=new URLSearchParams(params)
    next.delete('paylater')
    next.delete('provider')
    next.delete('convert')
    setParams(next,{replace:true})
  }
  const planningQuery=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal)})
  const planning=planningQuery.data
  const convertId=params.get('convert')
  const scenarioQuery=useQuery({queryKey:scenariosKey(uid),queryFn:({signal})=>loadScenarios(uid,signal),enabled:!!convertId})
  const convertScenario=scenarioQuery.data?.find(item=>item.id===convertId)
  const {events,calculationError}=useMemo(()=>{
    try{return {events:planning?buildOccurrences(planning,workspace,bangkokToday()):new Map(),calculationError:null}}
    catch(error){return {events:new Map(),calculationError:error}}
  },[planning,workspace])
  const planError=planningQuery.error??calculationError
  const needsPlan=tab!=='all'||paylaterOpen||convertScenario?.kind==='paylater'
  const requestedEditor=editing??(params.has('add')?{type:params.get('add')==='income'?'income':'expense'} as Editing:null)
  const closeEditor=()=>{
    setEditing(null)
    if(params.has('add')||params.has('entry')||convertId){
      const next=new URLSearchParams(params)
      next.delete('add')
      next.delete('entry')
      next.delete('convert')
      setParams(next,{replace:true})
    }
  }
  const openEditor=(type:Entry['type'],original?:Entry)=>{setNotice('');setEditing({type,original})}
  const months=useMemo(()=>monthsInRange(filters.start,filters.end),[filters.start,filters.end])
  const current=currentMonth(),prior=shiftMonth(current,-1)
  const tripId=filters.tripId??''
  const specificTrip=isSpecificTrip(tripId)
  const allDates=specificTrip&&!useTripDateRange
  const needsLedger=tab==='all'||params.has('entry')
  const ledgerMonths=needsLedger&&!allDates?months:[]
  const tripQuery=useQuery({queryKey:tripTransactionsKey(uid,tripId),queryFn:({signal})=>loadTripEntries(uid,tripId,signal),enabled:needsLedger&&allDates})
  const needsHistory=requestedEditor||params.has('entry')||slips
  const queryMonths=[...new Set([...ledgerMonths,...(needsHistory?[current]:[]),...(needsHistory&&historyPrevious?[prior]:[])])]
  const queries=useQueries({queries:queryMonths.map(month=>({queryKey:transactionsKey(uid,month),queryFn:({signal}:{signal:AbortSignal})=>loadMonth(uid,month,signal)}))})
  const byMonth=new Map(queryMonths.map((month,i)=>[month,queries[i]]))
  const selected=needsLedger&&allDates?[tripQuery]:ledgerMonths.map(month=>byMonth.get(month)!)
  const loading=selected.some(result=>result.isPending)
  const fetching=selected.some(result=>result.isFetching)
  const problem=selected.find(result=>result.isError)
  const complete=!loading&&!problem&&selected.every(result=>result.data!==undefined)
  const entries=complete?selected.flatMap(result=>result.data??[]):[]
  const original=entries.find(e=>e.id===params.get('entry')&&!linked(e)&&!originated(e))
  const activeEditor=requestedEditor??(original?{original,type:original.type}:null)
  const history=[...new Map([current,prior].flatMap(month=>byMonth.get(month)?.data??queryClient.getQueryData<Entry[]>(transactionsKey(uid,month))??[]).map(entry=>[entry.id,entry])).values()]
  const historyLoading=queries.some((result,i)=>[current,prior].includes(queryMonths[i])&&result.isFetching)
  const historyProblem=queries.find((result,i)=>[current,prior].includes(queryMonths[i])&&result.isError)
  const historyMessage=historyProblem?dataError(historyProblem.error):''
  function loadHistory(){
    setHistoryPrevious(true)
    const previous=byMonth.get(prior)
    if(previous?.isError)void previous.refetch()
  }
  const visible=filterEntries(entries,filters,workspace,allDates)
  const today=bangkokToday()
  const totals=cashTotals(visible,today)
  const calendarMonths=allDates?[...new Set(visible.map(e=>e.date.slice(0,7)))].sort():months
  const inScope=(date:string)=>allDates?calendarMonths.includes(date.slice(0,7)):date>=filters.start&&date<=filters.end
  const focusDate=selectedDate&&inScope(selectedDate)?selectedDate:
    inScope(today)&&(!filterCount||visible.some(e=>e.date===today))?today:
    visible[0]?.date??(allDates?today:filters.start)
  const days=calendar?calendarMonth(visible,focusDate.slice(0,7),today):[]
  const day=days.find(d=>d.date===focusDate)
  const rows=day?.rows??visible
  const mutation=useMutation({
    mutationFn:(change:EntryChange)=>saveEntry(uid,change,convertScenario?.kind==='income'?convertScenario:undefined),
    onSuccess:async(entry,change)=>{
      if(!change.original&&!change.remove&&entry.type==='expense'){
        const tripId=entry.tripId??null
        setLastExpenseTripId(tripId)
        try{
          if(tripId)localStorage.setItem(lastExpenseTripKey,tripId)
          else localStorage.removeItem(lastExpenseTripKey)
        }catch{
          // The current page still remembers the trip when browser storage is unavailable.
        }
      }
      const affected=[...new Set([entry.month,change.original?.month].filter((month):month is string=>!!month))]
      await Promise.all(affected.map(month=>queryClient.cancelQueries({queryKey:transactionsKey(uid,month),exact:true})))
      for(const month of affected){
        const key=transactionsKey(uid,month)
        if(queryClient.getQueryData<Entry[]>(key)!==undefined){
          queryClient.setQueryData<Entry[]>(key,old=>[...(old??[]).filter(item=>item.id!==entry.id),...(!entry.deletedAt&&entry.month===month?[entry]:[])])
        }else{
          // Do not create an incomplete month cache from a single saved record.
          await queryClient.invalidateQueries({queryKey:key,exact:true,refetchType:'active'})
        }
      }
      const trips=new Set([entry.tripId,change.original?.tripId])
      for(const tripId of trips)if(tripId)await queryClient.invalidateQueries({queryKey:tripTransactionsKey(uid,tripId)})
      if(entry.planningRelevant||change.original?.planningRelevant)await queryClient.invalidateQueries({queryKey:planningKey(uid),exact:true,refetchType:'active'})
      if(convertScenario&&!convertScenario.convertedId&&!change.remove&&convertScenario.kind==='income'){
        await queryClient.invalidateQueries({queryKey:scenariosKey(uid)})
        setParams({}, {replace:true})
      }
      setNotice((change.remove?'ลบรายการแล้ว':'บันทึกรายการแล้ว')+(entry.treatment==='cardPurchase'||change.original?.treatment==='cardPurchase'?' · หากยืนยันใบแจ้งยอดแล้ว กรุณาตรวจยอดใบแจ้งยอดอีกครั้ง':''))
    },
  })
  async function saveMany(rows:EntryFields[]){
    await saveMonthlyIncome(uid,rows,workspace)
    await Promise.all([...rows.map(row=>transactionsKey(uid,row.month)),...(rows.some(row=>row.planningRelevant)?[planningKey(uid)]:[])].map(queryKey=>
      queryClient.invalidateQueries({queryKey,exact:true,refetchType:'active'})))
    setNotice('บันทึกรายรับแล้ว '+rows.length+' รายการ')
  }
  async function save(change:EntryChange){await mutation.mutateAsync(change)}
  async function savePlanning(command:PlanningCommand,conversion?:{id:string;revision:number;convertedId:string}){
    if(!planning)throw Error('ข้อมูลแผนยังโหลดไม่ครบ')
    const result=await commitPlanning(uid,planning,workspace,command,conversion)
    await applyPlanningResult(queryClient,uid,planning,result)
    if(command.kind==='split'||command.kind==='attach'||command.kind==='origin')setExpandedRow(null)
    setNotice('บันทึกข้อมูลแล้ว')
  }
  async function saveOrigin(command:OriginCommand){
    const conversion=convertScenario&&!convertScenario.convertedId?{id:convertScenario.id,revision:convertScenario.revision,convertedId:command.purchaseId}:undefined
    await savePlanning(command,conversion)
    if(conversion){await queryClient.invalidateQueries({queryKey:scenariosKey(uid)});setParams({}, {replace:true})}
  }
  async function savePayLater(methodId:string,rows:PayLaterRow[]){
    const month=convertScenario?.payload.billingMonth
    if(convertScenario&&(convertScenario.kind!=='paylater'||convertScenario.payload.methodId!==methodId||!rows.some(r=>r.billingMonth===month)))throw Error('กรุณาตรวจสอบเดือนและผู้ให้บริการตามสถานการณ์')
    const conversion=convertScenario?{id:convertScenario.id,revision:convertScenario.revision,convertedId:methodId+':'+month}:undefined
    await savePlanning({kind:'paylater',methodId,rows},conversion)
    if(conversion){await queryClient.invalidateQueries({queryKey:scenariosKey(uid)});setParams({}, {replace:true})}
  }
  function patch(value:Partial<Filters>){setFilters(old=>({...old,...value}));pickDay('')}
  function chooseTrip(nextTrip:string){
    if(nextTrip===tripId)return
    const specific=isSpecificTrip(nextTrip)
    const clearCategory=specific&&workspace.categories.items.some(c=>c.id===filters.categoryId&&c.type==='income')
    setUseTripDateRange(false)
    patch({tripId:nextTrip,...(specific&&filters.type==='income'?{type:''}:{}),...(clearCategory?{categoryId:'',subcategoryId:''}:{})})
  }
  function chooseType(type:string){
    const clearTrip=type==='income'&&specificTrip
    if(clearTrip)setUseTripDateRange(false)
    patch({type,categoryId:'',subcategoryId:'',...(clearTrip?{tripId:''}:{})})
  }
  function selectMonth(month:string){const next=monthRange(month);setRange(next);setRangeMode('month');setRangeError('');patch(next)}
  function applyRange(){
    try{
      const requested=monthsInRange(range.start,range.end)
      if(requested.length>12)throw new Error('เลือกช่วงเวลาไม่เกิน 12 เดือนต่อครั้ง เพื่อลดการโหลดข้อมูล')
      patch(range);setRangeError('')
    }catch(error){setRangeError(dataError(error))}
  }
  function reset(){
    setFilters(defaults())
    setRange(monthRange(current))
    setRangeMode('month')
    setRangeError('')
    setUseTripDateRange(false)
    pickDay('')
  }
  function download(){
    const scope=allDates?'trip-all-dates':filters.start+'_'+filters.end
    setCsvError(downloadTransactionsCsv(visible,workspace,scope))
  }
  const categoryType=specificTrip?'expense':filters.type
  const categoryOptions=workspace.categories.items.filter(c=>!categoryType||c.type===categoryType)
  const subcategoryOptions=categoryOptions.find(c=>c.id===filters.categoryId)?.children??[]
  const activeFilters=[
    filters.search&&'“'+filters.search+'”',
    tripId===':none'?'ไม่ระบุทริป':workspace.trips.items.find(t=>t.id===tripId)?.name,
    filters.type&&(filters.type==='income'?'รายรับ':'รายจ่าย'),
    filters.status&&(filters.status==='pending'?'รอรับ / รอจ่าย':'รับแล้ว / จ่ายแล้ว'),
    categoryOptions.find(c=>c.id===filters.categoryId)?.name,
    subcategoryOptions.find(c=>c.id===filters.subcategoryId)?.name,
  ].filter(Boolean)
  return <>
    <header className="page-heading section-banner ledger-heading"><h1>รายการรับจ่าย</h1><div className="heading-actions"><button type="button" className="button" onClick={()=>setSlips(true)}><ScanLine size={18}/>อ่านสลิป</button><button className="button" type="button" onClick={()=>setParams({...Object.fromEntries(params),paylater:'1'})}>อัปเดต Pay Later</button><button className="button" type="button" onClick={()=>openEditor('income')}><Plus size={17}/>รายรับ</button><button className="button primary" type="button" onClick={()=>openEditor('expense')}><Plus size={17}/>รายจ่าย</button></div></header>
    {slips&&<SlipDialog key={uid} uid={uid} workspace={workspace} history={history} loadHistory={loadHistory} historyLoading={historyLoading} historyMessage={historyMessage} events={[...events.values()]} save={save} pay={savePlanning} link={attachSlip} close={()=>setSlips(false)}/>}
    {tab==='all'&&workspace.trips.items.length>0&&<label className="checkline small"><input type="checkbox" checked={travel} onChange={e=>setTravel(e.target.checked)}/>โหมดเที่ยว · ใช้ทริปล่าสุดกับรายจ่ายใหม่ในหน้านี้ {travel&&workspace.trips.items.find(t=>t.id===lastExpenseTripId)?.name}</label>}
    {notice&&<p className="success-text" role="status">{notice}</p>}
    {convertId&&scenarioQuery.isError&&<LoadFailure title="โหลดสถานการณ์ไม่สำเร็จ" error={scenarioQuery.error} fetching={scenarioQuery.isFetching} retry={()=>void scenarioQuery.refetch()}/>}
    {convertId&&(scenarioQuery.isSuccess&&!convertScenario||convertScenario?.convertedId)&&<p role="alert" className="notice">สถานการณ์ไม่พร้อมใช้งานหรือถูกแปลงแล้ว <button className="button compact" onClick={closeEditor}>กลับไปรายการ</button></p>}
    {convertId&&scenarioQuery.isPending&&<p className="notice" role="status">กำลังโหลดสถานการณ์…</p>}
    <div className="planning-tabs ledger-tabs" role="tablist" aria-label="มุมมองรายการ">
      {ledgerTabs.map(([key,label],index)=><button type="button" key={key} role="tab"
        id={'ledger-tab-'+key} aria-controls="ledger-content" aria-selected={tab===key}
        tabIndex={tab===key?0:-1} className={'plan-tab '+(tab===key?'active':'')}
        onClick={()=>setTab(key)} onKeyDown={event=>{
          const count=ledgerTabs.length
          const next={ArrowRight:(index+1)%count,ArrowLeft:(index+count-1)%count,Home:0,End:count-1}
          if(!Object.hasOwn(next,event.key))return
          event.preventDefault()
          const target=ledgerTabs[next[event.key as keyof typeof next]][0]
          setTab(target)
          document.getElementById('ledger-tab-'+target)?.focus()
        }}>{label}</button>)}
    </div>
    <div role="tabpanel" id="ledger-content" aria-labelledby={'ledger-tab-'+tab}>
    {needsPlan&&planningQuery.isPending&&<LoadingState title={tab==='due'?'กำลังโหลดยอดรอชำระ…':'กำลังโหลดหนี้และผ่อน…'}/>}
    {planError!=null&&<LoadFailure title={calculationError?'คำนวณยอดตามแผนไม่สำเร็จ':'โหลดข้อมูลแผนไม่สำเร็จ'} error={planError}
      fetching={planningQuery.isFetching} retry={()=>void planningQuery.refetch()}/>}
    {planning&&!planError&&tab==='due'&&<UpcomingPanel uid={uid} workspace={workspace} data={planning} events={events} month={dueMonth} onMonth={month=>setTab('due',month)} save={savePlanning} busy={false}/>}
    {planning&&!planError&&tab==='debt'&&<DebtPanel workspace={workspace} data={planning} events={events} save={savePlanning}/>}
    {tab==='all'&&<>
    <section className="panel ledger-filter-panel transaction-filters" aria-label="ตัวกรองรายการ">
      <div className="ledger-toolbar">
        <div className="ledger-tools">
          <LedgerViewSwitch calendar={calendar} change={changeView}/>
          <button type="button" className="filter-toggle" aria-controls="ledger-options" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}>
            <Search size={17}/>ค้นหาและกรอง
            {filterCount>0&&<span className="tag">{filterCount}</span>}
          </button>
        </div>
        {!allDates&&<div className={rangeMode==='custom'?'ledger-period custom-period':'ledger-period'}>
          <div className="month-navigation">
            <button className="icon-button" aria-label="เดือนก่อนหน้า" type="button" onClick={()=>selectMonth(shiftMonth(filters.start.slice(0,7),-1))}><ChevronLeft size={19}/></button>
            <DatePicker label="เดือน" mode="month" value={filters.start.slice(0,7)} onChange={selectMonth}/>
            <button className="icon-button" aria-label="เดือนถัดไป" type="button" onClick={()=>selectMonth(shiftMonth(filters.start.slice(0,7),1))}><ChevronRight size={19}/></button>
          </div>
          <PeriodPresets current={current} selected={filters.start.slice(0,7)} custom={rangeMode==='custom'} onMonth={selectMonth} onCustom={()=>setRangeMode('custom')}/>
        </div>}
      </div>
      {!allDates&&rangeMode==='custom'&&<div className="custom-range"><DatePicker label="ตั้งแต่" value={range.start} onChange={start=>setRange(old=>({...old,start}))}/><DatePicker label="ถึง" value={range.end} onChange={end=>setRange(old=>({...old,end}))}/><button type="button" className="button primary" onClick={applyRange}>ใช้ช่วงนี้</button>{rangeError&&<p role="alert" className="error-text">{rangeError}</p>}</div>}
      <div id="ledger-options" className="ledger-options">
      <div className="ledger-primary-filters"><label className="field ledger-search">ค้นหา<span className="search-input"><Search size={18}/><input type="search" value={filters.search} title="ค้นจากชื่อ หมวดหมู่ ทริป หรือหมายเหตุ" placeholder="ชื่อ หมวด ทริป" onChange={e=>patch({search:e.target.value})}/></span></label><SearchSelect label="ทริป" value={tripId} options={[{value:'',label:'ทั้งหมด'},{value:':none',label:'ไม่ระบุทริป'},...workspace.trips.items.toSorted(compareTripsByStartDate).map(t=>({value:t.id,label:tripLabel(t),search:t.startDate??''}))]} onChange={chooseTrip}/></div>
      {specificTrip&&<label className="checkline"><input type="checkbox" checked={useTripDateRange} onChange={e=>{setUseTripDateRange(e.target.checked);setShown(pageSize);setExpandedRow(null)}}/>จำกัดช่วงวันที่ของทริป</label>}
      <details className="ledger-advanced"><summary>ตัวกรองเพิ่มเติม{[filters.type,filters.status,filters.categoryId,filters.subcategoryId].filter(Boolean).length>0&&<span className="tag">{[filters.type,filters.status,filters.categoryId,filters.subcategoryId].filter(Boolean).length} ตัวกรองที่ใช้</span>}</summary><div className="form-grid">
        <SearchSelect label="ประเภท" searchable={false} value={filters.type} onChange={chooseType}
          options={[{value:'',label:'ทั้งหมด'},{value:'income',label:'รายรับ'},{value:'expense',label:'รายจ่าย'}]}/>
        <SearchSelect label="สถานะ" searchable={false} value={filters.status} onChange={status=>patch({status})}
          options={[{value:'',label:'ทั้งหมด'},{value:'settled',label:'รับแล้ว / จ่ายแล้ว'},{value:'pending',label:'รอรับ / รอจ่าย'}]}/>
        <SearchSelect label="หมวดหมู่" value={filters.categoryId} options={[{value:'',label:'ทั้งหมด'},...categoryOptions.map(c=>({value:c.id,label:c.icon+' '+c.name+(c.archived?' (เก็บถาวร)':'')}))]} onChange={categoryId=>patch({categoryId,subcategoryId:''})}/>
        <SearchSelect label="หมวดหมู่ย่อย" value={filters.subcategoryId} options={[{value:'',label:'ทั้งหมด'},...subcategoryOptions.map(c=>({value:c.id,label:c.name}))]} onChange={subcategoryId=>patch({subcategoryId})} disabled={!filters.categoryId}/>
      </div></details>
      <div className="filter-footer">
        <button type="button" className="button ghost compact" onClick={reset}>ล้างตัวกรอง</button>
        <p className="small muted">{allDates?'ทุกวันที่ของทริป':dateLabel(filters.start)+' – '+dateLabel(filters.end)} · กรองอัตโนมัติ</p>
      </div>
      </div>
      {activeFilters.length>0&&<p className="filter-summary small">สรุปตามตัวกรอง{!loading&&!problem&&<> ({visible.length} รายการ)</>} · {activeFilters.join(' · ')}</p>}
    </section>
    {problem?<LoadFailure title="โหลดรายการไม่สำเร็จ" error={problem.error}
      detail={!allDates&&errorCode(problem.error)==='failed-precondition'?'ระบบยังไม่พร้อมค้นหารายการช่วงนี้ ลองใหม่ภายหลัง หากยังพบปัญหาให้ตรวจสอบดัชนีรายการรับจ่ายใน Firebase':undefined}
      fetching={fetching} retry={()=>void Promise.all(selected.filter(q=>q.isError).map(q=>q.refetch()))}/>
      :loading?<LoadingState title={allDates?'กำลังโหลดรายการของทริป…':'กำลังโหลดรายการรับจ่าย…'}
        detail={allDates?undefined:'โหลดรายการแล้ว '+selected.filter(q=>q.data!==undefined).length+'/'+months.length+' เดือน'}/>:<>
      <CashSummary ledger earned={totals.actualEarned} out={totals.cashOut} net={totals.cashIn-totals.cashOut}/>
      <section className="panel ledger-panel"><div className="panel-head"><div><h2>{calendar?(allDates?'ทั้งทริป':months.length>1?'รวมทั้งช่วง':'เงินสดรายวัน'):'รายการบันทึก'}</h2>
        <p className="small muted ledger-totals" role="status">
          <span>{visible.length} รายการ</span>
          {totals.cardPurchases>0&&<span>ซื้อผ่านบัตร <strong>{money(totals.cardPurchases)}</strong></span>}
          {totals.installmentPurchases>0&&<span>ซื้อแบบผ่อน <strong>{money(totals.installmentPurchases)}</strong></span>}
          {totals.pendingIncome>0&&<span>รอรับ <strong>{money(totals.pendingIncome)}</strong></span>}
          {totals.pendingExpense>0&&<span>รอจ่าย <strong>{money(totals.pendingExpense)}</strong></span>}
        </p></div><div className="heading-actions"><RefreshButton variant="icon" label="โหลดรายการใหม่" fetching={fetching} disabled={mutation.isPending} refresh={()=>void Promise.all(selected.map(q=>q.refetch()))}/><button className="button compact" type="button" title="ส่งออกรายการทั้งหมดตามตัวกรอง" disabled={!visible.length||fetching} onClick={download}><Download size={17}/>CSV</button></div></div>
      {csvError&&<p role="alert" className="error-text">{csvError}</p>}
      <div className={day?'calendar-layout':undefined}>
      {day&&<CashCalendar days={days} selected={day} today={today} months={calendarMonths}
        start={allDates?undefined:filters.start} end={allDates?undefined:filters.end} select={pickDay}/>}
      <div className={day?'calendar-detail':undefined}>
      {day&&<DaySummary day={day}/>}
      {day&&!rows.length?<p className="small muted">{filterCount?'ไม่พบรายการวันนี้ตามตัวกรอง':'ไม่มีรายการในวันที่เลือก'}</p>:!rows.length?<div className="state-box"><Wallet size={28}/><h3>ไม่พบรายการ</h3><p>{filterCount?'ลองเปลี่ยนหรือล้างตัวกรอง':'เพิ่มรายการใหม่หรือเลือกช่วงเวลาอื่น'}</p>
        {filterCount>0&&<button type="button" className="button compact" onClick={reset}>ล้างตัวกรองทั้งหมด</button>}
      </div>:<div className="ledger-list">
        <div className="ledger-row ledger-header" aria-hidden="true"><span>รายการ / หมวดหมู่</span><span>จำนวนเงิน</span><span>สถานะ</span><span className="ledger-action-heading">จัดการ</span></div>
        {rows.slice(0,shown).map((entry,index)=>{
          const category=workspace.categories.items.find(c=>c.id===entry.categoryId),method=workspace.methods.items.find(m=>m.id===entry.paymentMethodId)
          const child=category?.children.find(c=>c.id===entry.subcategoryId)
          const trip=workspace.trips.items.find(t=>t.id===entry.tripId)
          const isLinked=linked(entry),isOrigin=originated(entry),expanded=expandedRow===entry.id,actionsId='ledger-actions-'+entry.id
          const pending=entry.status==='pending'
          const nonCashPurchase=entry.treatment==='cardPurchase'||entry.treatment==='installmentPurchase'
          const status=entry.type==='income'?(pending?'รอรับ':'รับแล้ว'):nonCashPurchase?entry.treatment==='installmentPurchase'?'ซื้อแบบผ่อน':'ซื้อผ่านบัตร':(pending?'รอจ่าย':'จ่ายแล้ว')
          const extra=[
            entry.replacesIncome==='salary'?'แทนเงินเดือนตามแผน':entry.replacesIncome==='extra'?'แทนรายได้ประจำอื่น':'',
            entry.tripId?'ทริป: '+(trip?.name??entry.tripId):'',
            entry.treatment==='cardPurchase'&&entry.cardDue?'ครบกำหนด '+dateLabel(entry.cardDue):'',
            entry.treatment==='installmentPurchase'?'ชำระตามตารางผ่อน':'',
            entry.treatment==='loanProceeds'?(entry.originPlanId?'ถอนเงินผ่อน · ไม่ใช่รายได้':'เงินกู้ที่ได้รับ'):'',
            isLinked?'ชำระหนี้ / แผน':isOrigin?'เชื่อมแผนผ่อนแล้ว':'',
          ].filter(Boolean).join(' · ')
          return <Fragment key={entry.id}>
          {!day&&rows[index-1]?.date!==entry.date&&<h3 className="ledger-day"><time dateTime={entry.date}>{dateLabel(entry.date)}</time></h3>}
          <article className={'ledger-row compact-ledger-row'+(expanded?' expanded':'')} aria-label={entry.title+' '+dateLabel(entry.date)}
            onKeyDown={event=>{
              if(expanded&&event.key==='Escape'&&!event.defaultPrevented){
                setExpandedRow(null)
                event.currentTarget.querySelector<HTMLButtonElement>('.ledger-manage')?.focus()
              }
            }}>
            <div className="ledger-name">
              <span className="category-icon" aria-hidden="true" style={{background:category?category.color+'1a':'var(--soft)'}}>{category?.icon??<Wallet size={17}/>}</span>
              <div className="ledger-copy">
                <strong className="ledger-title">{entry.title}</strong>
                <p className="ledger-meta">{category?.name??entry.categoryId}{child?' / '+child.name:''}{method&&<span className="ledger-method">{method.name}</span>}</p>
                {extra&&<p className="ledger-meta ledger-extra">{extra}</p>}
              </div>
            </div>
            {pending||nonCashPurchase?<strong className="ledger-amount muted"><span className="sr-only">ยังไม่กระทบเงินสด </span>{money(entry.amountMinor)}</strong>:
              <strong className={'ledger-amount '+(entry.type==='income'?'income-text':'expense-text')}>{entry.type==='income'?'+':'−'}{money(entry.amountMinor)}</strong>}
            <span className={'tag ledger-status '+(pending?'pending-tag':'settled-tag')}>{status}</span>
            <button className="icon-button ledger-manage" type="button" aria-label={'จัดการ '+entry.title} title="จัดการรายการ" aria-expanded={expanded} aria-controls={expanded?actionsId:undefined} onClick={()=>setExpandedRow(expanded?null:entry.id)}><MoreHorizontal size={20}/></button>
            {expanded&&<div className="ledger-action-panel" id={actionsId}>
              {isLinked?<button className="button compact" type="button" onClick={()=>{setTab('due',events.get(entry.occurrenceId??'')?.due.slice(0,7)??entry.month)}}>จัดการยอดชำระที่เชื่อมแผน</button>:isOrigin?<button className="button compact" type="button" onClick={()=>setTab('debt')}>ดูแผนผ่อน</button>:<>
                {planning&&entry.type==='expense'&&entry.status==='settled'&&<><SplitExpense source={entry} save={savePlanning}/><PurchaseLink workspace={workspace} source={entry} data={planning} save={savePlanning}/></>}
                <button className="button compact" type="button" aria-label={'แก้ไข '+entry.title} disabled={mutation.isPending} onClick={()=>openEditor(entry.type,entry)}><Pencil size={16}/>แก้ไข</button>
                <button className="button compact danger" type="button" aria-label={'ลบ '+entry.title} disabled={mutation.isPending} onClick={()=>{setNotice('');setDeleting(entry)}}><Trash2 size={16}/>ลบ</button>
                {!entry.replacesIncome&&entry.treatment==='ordinary'&&<Link className="button compact" to={"/planning?entry="+encodeURIComponent(entry.id)+"&month="+entry.month}>เชื่อมกับแผน</Link>}
              </>}
            </div>}
          </article></Fragment>
        })}
        {shown<rows.length&&<button className="button wide" type="button" onClick={()=>setShown(old=>old+pageSize)}>แสดงเพิ่ม ({rows.length-shown} รายการ)</button>}
      </div>}
      </div>
      </div>
      </section>
    </>}
    </>}
    </div>
    {activeEditor&&(!convertId||(convertScenario&&!convertScenario.convertedId&&convertScenario.kind!=='paylater'&&convertScenario.kind!=='recurring'&&convertScenario.kind!=='once'&&convertScenario.kind!=='settlement'))&&<EntryEditor key={(convertScenario?.id??activeEditor.original?.id??activeEditor.type)} workspace={workspace} history={history} original={activeEditor.original} type={convertScenario?.kind==='income'?'income':activeEditor.type} lastExpenseTripId={travel?lastExpenseTripId:null} planning={planning} convertScenario={convertScenario} onClose={closeEditor} onDismiss={params.has('add')&&location.state?.quickAdd?()=>navigate(-1):undefined} save={save} saveMany={saveMany} saveOrigin={saveOrigin} savePayLater={savePayLater} historyLoading={historyLoading} historyMessage={historyMessage} loadHistory={loadHistory}/>}
    {(paylaterOpen||convertScenario?.kind==='paylater'&&!convertScenario.convertedId)&&planning&&!planError&&<PayLaterEditor workspace={workspace} data={planning} methodId={String(convertScenario?.payload.methodId??params.get('provider')??'')} conversion={convertScenario?.kind==='paylater'?{billingMonth:String(convertScenario.payload.billingMonth??''),amountMinor:Number(convertScenario.payload.amountMinor??0),dueDate:String(convertScenario.payload.dueDate??'')}:undefined} onClose={closePayLater} save={savePayLater}/>}
    {convertScenario?.kind==='settlement'&&!convertScenario.convertedId&&<p className="notice">การปิดหนี้ก่อนกำหนดยังสร้างรายการจริงจากสถานการณ์นี้ไม่ได้ กรุณาชำระจากแท็บรอชำระหลังตรวจยอดกับผู้ให้กู้</p>}
    {convertScenario&&(convertScenario.kind==='recurring'||convertScenario.kind==='once')&&!convertScenario.convertedId&&<PlanEditor workspace={workspace} original={(convertScenario.kind==='once'?{...auditNew(),id:'plan-'+convertScenario.id,kind:'once',name:convertScenario.name,categoryId:String(convertScenario.payload.categoryId??'other'),subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{dueDate:String(convertScenario.payload.date??''),amountMinor:Number(convertScenario.payload.amountMinor??0),estimated:false}}:{...auditNew(),id:'plan-'+convertScenario.id,kind:'recurring',name:convertScenario.name,categoryId:String(convertScenario.payload.categoryId??'other'),subcategoryId:null,methodId:null,provider:'',note:'',status:'active',inactiveFrom:null,terms:{startDate:String(convertScenario.payload.date??''),endDate:null,intervalMonths:1,amountMinor:Number(convertScenario.payload.amountMinor??0),estimated:false}}) as Plan} onClose={()=>setParams({}, {replace:true})} save={async plan=>{await savePlanning({kind:'plan',plan},{id:convertScenario.id,revision:convertScenario.revision,convertedId:plan.id});await queryClient.invalidateQueries({queryKey:scenariosKey(uid)});setParams({}, {replace:true})}}/>}
    {deleting&&<Editor title="ลบรายการ" description="เมื่อลบแล้ว รายการนี้จะไม่รวมในยอดสรุป" onClose={()=>setDeleting(null)} onSave={()=>save({id:deleting.id,fields:deleting,original:deleting,remove:true})} saveLabel="ยืนยันลบ"><p>ลบ <strong>{deleting.title}</strong> จำนวน {money(deleting.amountMinor)} ใช่หรือไม่?{deleting.replacesIncome&&' เมื่อลบจะกลับไปใช้ยอดตามแผนของเดือนนี้'}</p></Editor>}
  </>
}
