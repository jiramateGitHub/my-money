import { PeriodPresets } from '../../components/PeriodPresets'
import { Fragment, useMemo, useState } from 'react'
import { useQuery, useQueries, useMutation } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Download, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Trash2, Wallet } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { currentMonth, dateAt, dateLabel, shiftMonth } from '../../lib/dates'
import { dataError, errorCode } from '../../lib/errors'
import { money } from '../../lib/money'
import { Editor } from '../../components/Editor'
import { DatePicker } from '../../components/DatePicker'
import { SearchSelect } from '../../components/SearchSelect'
import { compareTripsByStartDate,tripLabel } from '../settings/schema'
import type { Workspace } from '../settings/schema'
import { cashTotals, csvText, filterEntries, linked, monthsInRange } from './domain'
import type { Entry, EntryFields, Filters } from './domain'
import { loadMonth, loadTripEntries, saveMonthlyIncome, saveEntry, transactionsKey, tripTransactionsKey } from './repository'
import type { EntryChange } from './repository'
import { EntryEditor } from './EntryEditor'

const monthRange=(month:string)=>({start:month+'-01',end:dateAt(month,31)})
const defaults=():Filters=>({...monthRange(currentMonth()),search:'',type:'',status:'',categoryId:'',subcategoryId:'',tripId:''})
const isSpecificTrip=(tripId?:string)=>!!tripId&&tripId!==':none'
const pageSize=50
type Editing={type:Entry['type'];original?:Entry}
export default function TransactionsPage({uid,workspace}:{uid:string;workspace:Workspace}){
  const [params,setParams]=useSearchParams()
  const lastExpenseTripKey='my-money:last-expense-trip:'+uid
  const [lastExpenseTripId,setLastExpenseTripId]=useState<string|null>(()=>{
    try{return localStorage.getItem(lastExpenseTripKey)}catch{return null}
  })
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
  const [expandedRow,setExpandedRow]=useState<string|null>(null)
  const activeEditor=editing??(params.has('add')?{type:params.get('add')==='income'?'income':'expense'} as Editing:null)
  const closeEditor=()=>{setEditing(null);if(params.has('add'))setParams({}, {replace:true})}
  const openEditor=(type:Entry['type'],original?:Entry)=>{setNotice('');setEditing({type,original})}
  const months=useMemo(()=>monthsInRange(filters.start,filters.end),[filters.start,filters.end])
  const current=currentMonth(),prior=shiftMonth(current,-1)
  const tripId=filters.tripId??''
  const specificTrip=isSpecificTrip(tripId)
  const allDates=specificTrip&&!useTripDateRange
  const tripQuery=useQuery({queryKey:tripTransactionsKey(uid,tripId),queryFn:({signal})=>loadTripEntries(uid,tripId,signal),enabled:allDates})
  const queryMonths=[...new Set([...(allDates?[]:months),...(activeEditor&&!activeEditor.original?[current,...(historyPrevious?[prior]:[])]:[])])]
  const queries=useQueries({queries:queryMonths.map(month=>({queryKey:transactionsKey(uid,month),queryFn:({signal}:{signal:AbortSignal})=>loadMonth(uid,month,signal)}))})
  const byMonth=new Map(queryMonths.map((month,i)=>[month,queries[i]]))
  const selected=allDates?[tripQuery]:months.map(month=>byMonth.get(month)!)
  const loading=selected.some(result=>result.isPending)
  const fetching=selected.some(result=>result.isFetching)
  const problem=selected.find(result=>result.isError)
  const complete=!loading&&!problem&&selected.every(result=>result.data!==undefined)
  const entries=complete?selected.flatMap(result=>result.data??[]):[]
  const history=[...new Map([current,prior].flatMap(month=>byMonth.get(month)?.data??queryClient.getQueryData<Entry[]>(transactionsKey(uid,month))??[]).map(entry=>[entry.id,entry])).values()]
  const historyLoading=queries.some((result,i)=>[current,prior].includes(queryMonths[i])&&result.isFetching)
  const historyProblem=queries.find((result,i)=>[current,prior].includes(queryMonths[i])&&result.isError)
  const historyMessage=historyProblem?dataError(historyProblem.error):''
  const visible=filterEntries(entries,filters,workspace,allDates)
  const totals=cashTotals(visible)
  const mutation=useMutation({
    mutationFn:(change:EntryChange)=>saveEntry(uid,change),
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
      if(entry.planningRelevant||change.original?.planningRelevant)await queryClient.invalidateQueries({queryKey:['uid',uid,'planningInputs'],exact:true,refetchType:'none'})
      setNotice((change.remove?'ลบรายการแล้ว':'บันทึกรายการแล้ว')+(entry.treatment==='cardPurchase'||change.original?.treatment==='cardPurchase'?' · หากยืนยันใบแจ้งยอดแล้ว กรุณาตรวจยอดใบแจ้งยอดอีกครั้ง':''))
    },
  })
  async function saveMany(rows:EntryFields[]){
    await saveMonthlyIncome(uid,rows,workspace)
    await Promise.all([...rows.map(row=>transactionsKey(uid,row.month)),['uid',uid,'planningInputs']].map(queryKey=>
      queryClient.invalidateQueries({queryKey,exact:true,refetchType:'active'})))
    setNotice('บันทึกรายรับแล้ว '+rows.length+' รายการ')
  }
  async function save(change:EntryChange){await mutation.mutateAsync(change)}
  function patch(value:Partial<Filters>){setFilters(old=>({...old,...value}));setShown(pageSize);setExpandedRow(null)}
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
  function reset(){const next=defaults();setFilters(next);setRange(monthRange(current));setRangeMode('month');setRangeError('');setUseTripDateRange(false);setShown(pageSize);setExpandedRow(null)}
  function download(){
    const url=URL.createObjectURL(new Blob([csvText(visible,workspace)],{type:'text/csv;charset=utf-8'}))
    const scope=allDates?'trip-all-dates':filters.start+'_'+filters.end
    const link=document.createElement('a');link.href=url;link.download='my-money-'+scope+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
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
    <header className="page-heading section-banner ledger-heading"><h1>รายการรับจ่าย</h1><div className="heading-actions"><button className="button" type="button" onClick={()=>openEditor('income')}><Plus size={17}/>รายรับ</button><button className="button primary" type="button" onClick={()=>openEditor('expense')}><Plus size={17}/>รายจ่าย</button></div></header>
    {notice&&<p className="success-text" role="status">{notice}</p>}
    <section className="panel ledger-filter-panel transaction-filters" aria-label="ตัวกรองรายการ">
      {!allDates&&<>
      <div className="ledger-period"><div className="month-navigation"><button className="icon-button" aria-label="เดือนก่อนหน้า" type="button" onClick={()=>selectMonth(shiftMonth(filters.start.slice(0,7),-1))}><ChevronLeft size={19}/></button><DatePicker label="เดือน" mode="month" value={filters.start.slice(0,7)} onChange={selectMonth}/><button className="icon-button" aria-label="เดือนถัดไป" type="button" onClick={()=>selectMonth(shiftMonth(filters.start.slice(0,7),1))}><ChevronRight size={19}/></button></div><PeriodPresets current={current} selected={filters.start.slice(0,7)} custom={rangeMode==='custom'} onMonth={selectMonth} onCustom={()=>setRangeMode('custom')}/></div>
      {rangeMode==='custom'&&<div className="custom-range"><DatePicker label="ตั้งแต่" value={range.start} onChange={start=>setRange(old=>({...old,start}))}/><DatePicker label="ถึง" value={range.end} onChange={end=>setRange(old=>({...old,end}))}/><button type="button" className="button primary" onClick={applyRange}>ใช้ช่วงนี้</button>{rangeError&&<p role="alert" className="error-text">{rangeError}</p>}</div>}
      </>}
      <button type="button" className="filter-toggle" aria-controls="ledger-options" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}>
        <Search size={17}/>ค้นหาและกรองรายการ
        {filterCount>0&&<span className="tag">{filterCount}</span>}
        <ChevronRight size={17}/>
      </button>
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
      {activeFilters.length>0&&<p className="filter-summary small">กำลังกรอง · {activeFilters.join(' · ')}</p>}
    </section>
    {loading?<section className="panel state-box" role="status">{allDates?'กำลังโหลดรายการของทริป…':'กำลังโหลดรายการ '+selected.filter(q=>q.data!==undefined).length+'/'+months.length+' เดือน…'}</section>:problem?<section className="panel state-box" role="alert"><h2>โหลดรายการไม่สำเร็จ</h2><p>{!allDates&&errorCode(problem.error)==='failed-precondition'?'ยังไม่พร้อมโหลดรายการ กรุณาตรวจสอบ Firestore Index ใน firebase Console (transactions: deletedAt, month, date) แล้วลองใหม่':dataError(problem.error)}</p><button className="button" type="button" disabled={fetching} onClick={()=>void Promise.all(selected.filter(q=>q.isError).map(q=>q.refetch()))}>ลองใหม่</button></section>:<>
      <div className="ledger-summary transaction-summary">
        <section className="panel cash-card income"><div className="cash-label"><ArrowDownLeft size={19}/>รายรับจริง</div><strong>{money(totals.actualEarned)}</strong><p className="small muted">ไม่รวมเงินกู้</p></section>
        <section className="panel cash-card expense"><div className="cash-label"><ArrowUpRight size={19}/>เงินออกจริง</div><strong>{money(totals.cashOut)}</strong><p className="small muted">ไม่รวมยอดซื้อผ่านบัตร</p></section>
        <section className="panel cash-card remaining"><div className="cash-label"><Wallet size={19}/>เงินสดสุทธิ</div><strong>{money(totals.cashIn-totals.cashOut)}</strong><p className="small muted">รวมเงินกู้ที่ได้รับ หากมี</p></section>
      </div>
      <section className="panel ledger-panel"><div className="panel-head"><div><h2>รายการบันทึก</h2><p className="small muted" role="status">{visible.length} รายการ · ซื้อผ่านบัตร {money(totals.cardPurchases)}</p><p className="small muted">รอรับ {money(totals.pendingIncome)} · รอจ่าย {money(totals.pendingExpense)}</p></div><div className="heading-actions"><button className="icon-button" type="button" aria-label="โหลดรายการใหม่" title="โหลดรายการใหม่" disabled={fetching||mutation.isPending} onClick={()=>void Promise.all(selected.map(q=>q.refetch()))}><RefreshCw size={18} className={fetching?'animate-spin':''}/></button><button className="button compact" type="button" disabled={!visible.length||fetching} onClick={download}><Download size={17}/>CSV</button></div></div>
      {!visible.length?<div className="state-box"><Wallet size={28}/><h3>ไม่พบรายการ</h3><p>{filterCount?'ลองเปลี่ยนหรือล้างตัวกรอง':'เพิ่มรายการใหม่หรือเลือกช่วงเวลาอื่น'}</p></div>:<div className="ledger-list">
        <div className="ledger-row ledger-header" aria-hidden="true"><span>รายการ / หมวดหมู่</span><span>จำนวนเงิน</span><span>สถานะ</span><span className="ledger-action-heading">จัดการ</span></div>
        {visible.slice(0,shown).map((entry,index)=>{
          const category=workspace.categories.items.find(c=>c.id===entry.categoryId),method=workspace.methods.items.find(m=>m.id===entry.paymentMethodId)
          const child=category?.children.find(c=>c.id===entry.subcategoryId)
          const trip=workspace.trips.items.find(t=>t.id===entry.tripId)
          const isLinked=linked(entry),expanded=expandedRow===entry.id,actionsId='ledger-actions-'+entry.id
          const pending=entry.status==='pending'
          const status=entry.type==='income'?(pending?'รอรับ':'รับแล้ว'):(pending?'รอจ่าย':'จ่ายแล้ว')
          return <Fragment key={entry.id}>
          {visible[index-1]?.date!==entry.date&&<h3 className="ledger-day"><time dateTime={entry.date}>{dateLabel(entry.date)}</time></h3>}
          <article className={'ledger-row compact-ledger-row'+(expanded?' expanded':'')} aria-label={dateLabel(entry.date)}>
            <div className="ledger-name">
              <span className="category-icon" aria-hidden="true" style={{background:(category?.color??'#6366f1')+'1a'}}>{category?.icon??'📦'}</span>
              <div className="ledger-copy">
                <strong className="ledger-title">{entry.title}</strong>
                <p className="ledger-meta">{category?.name??entry.categoryId}{child?' / '+child.name:''}{method&&<span className="ledger-method">{method.name}</span>}</p>
                {(entry.replacesIncome||entry.tripId||entry.treatment!=='ordinary'||isLinked)&&<p className="ledger-meta ledger-extra">{[entry.replacesIncome==='salary'?'แทนเงินเดือนตามแผน':entry.replacesIncome==='extra'?'แทนรายได้ประจำอื่น':'',entry.tripId?'ทริป: '+(trip?.name??entry.tripId):'',entry.treatment==='cardPurchase'?'ซื้อผ่านบัตร · ครบกำหนด '+(entry.cardDue?dateLabel(entry.cardDue):'–'):'',entry.treatment==='loanProceeds'?'เงินกู้ที่ได้รับ':'',isLinked?'เชื่อมแผนแล้ว':''].filter(Boolean).join(' · ')}</p>}
              </div>
            </div>
            <strong className={'ledger-amount '+(entry.type==='income'?'income-text':'expense-text')}>{entry.type==='income'?'+':'−'}{money(entry.amountMinor)}</strong>
            <span className={'tag ledger-status '+(pending?'pending-tag':'settled-tag')}>{status}</span>
            <button className="icon-button ledger-manage" type="button" aria-label={'จัดการ '+entry.title} title="จัดการรายการ" aria-expanded={expanded} aria-controls={expanded?actionsId:undefined} onClick={()=>setExpandedRow(expanded?null:entry.id)}><MoreHorizontal size={20}/></button>
            {expanded&&<div className="ledger-action-panel" id={actionsId}>
              {isLinked?<Link className="button compact" to={"/planning?occurrence="+encodeURIComponent(entry.occurrenceId??entry.statementId??"")}>จัดการยอดชำระที่เชื่อมแผน</Link>:<>
                <button className="button compact" type="button" aria-label={'แก้ไข '+entry.title} disabled={mutation.isPending} onClick={()=>openEditor(entry.type,entry)}><Pencil size={16}/>แก้ไข</button>
                <button className="button compact danger" type="button" aria-label={'ลบ '+entry.title} disabled={mutation.isPending} onClick={()=>{setNotice('');setDeleting(entry)}}><Trash2 size={16}/>ลบ</button>
                {!entry.replacesIncome&&entry.treatment==='ordinary'&&<Link className="button compact" to={"/planning?entry="+encodeURIComponent(entry.id)+"&month="+entry.month}>เชื่อมกับแผน</Link>}
              </>}
            </div>}
          </article></Fragment>
        })}
        {shown<visible.length&&<button className="button wide" type="button" onClick={()=>setShown(old=>old+pageSize)}>แสดงเพิ่ม ({visible.length-shown} รายการ)</button>}
      </div>}
      </section>
    </>}
    {activeEditor&&<EntryEditor key={activeEditor.original?.id??activeEditor.type} workspace={workspace} history={history} original={activeEditor.original} type={activeEditor.type} lastExpenseTripId={lastExpenseTripId} onClose={closeEditor} save={save} saveMany={saveMany} historyLoading={historyLoading} historyMessage={historyMessage} loadHistory={()=>{setHistoryPrevious(true);const previous=byMonth.get(prior);if(previous?.isError)void previous.refetch()}}/>}
    {deleting&&<Editor title="ลบรายการ" description="เมื่อลบแล้ว รายการนี้จะไม่รวมในยอดสรุป" onClose={()=>setDeleting(null)} onSave={()=>save({id:deleting.id,fields:deleting,original:deleting,remove:true})} saveLabel="ยืนยันลบ"><p>ลบ <strong>{deleting.title}</strong> จำนวน {money(deleting.amountMinor)} ใช่หรือไม่?{deleting.replacesIncome&&' เมื่อลบจะกลับไปใช้ยอดตามแผนของเดือนนี้'}</p></Editor>}
  </>
}
