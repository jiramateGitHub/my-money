import { LoadingState,LoadFailure } from '../../components/QueryState'
import { forecastDetails, type MonthDetail } from './forecastDetails'
import { Ending, MonthBreakdown } from './MonthBreakdown'
import { Fragment,useMemo,useState,useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link,useNavigate } from 'react-router-dom'
import { Calculator } from 'lucide-react'
import { queryClient } from '../../lib/queryClient'
import { bangkokToday,currentMonth,monthLabel,shiftMonth } from '../../lib/dates'
import { dataError } from '../../lib/errors'
import { money } from '../../lib/money'
import type { Workspace } from '../settings/schema'
import { loadMonth,transactionsKey } from '../transactions/repository'
import { buildOccurrences,forecastPreview,mergeEntries } from './domain'
import type { Occurrence,Scenario } from './domain'
import { loadPlanning,planningKey } from './repository'
import { applyScenario,validatedScenario,scenarioProceeds,deleteScenario,loadScenarios,saveScenario,scenariosKey } from './scenarios'
import { WhatIfEditor } from './WhatIfEditor'
import { IncomeHistory } from './IncomeHistory'

export default function PlanningPage({uid,workspace}:{uid:string;workspace:Workspace}){
  const today=bangkokToday()
  const navigate=useNavigate()
  const [expanded,setExpanded]=useState('')
  const [horizon,setHorizon]=useState(workspace.preferences.forecastMonths)
  const [scenario,setScenario]=useState<Scenario|null>(null)
  const comparisonPanel=useRef<HTMLElement>(null)
  const returnFocus=useRef<HTMLButtonElement>(null)
  function closeComparison(){
    setScenario(null)
    setNotice('')
    returnFocus.current?.focus()
  }
  function compare(next:Scenario){
    setExpanded('')
    setScenario(next)
    requestAnimationFrame(()=>{
      comparisonPanel.current?.focus({preventScroll:true})
      comparisonPanel.current?.scrollIntoView({block:'start'})
    })
  }
  const [editing,setEditing]=useState<Scenario|null>(null)
  const [whatIf,setWhatIf]=useState(false)
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function persist(item:Scenario,action:'save'|'convert'|'delete'){
    if(busy)return
    setBusy(true);setError('');setNotice('')
    try{
      const key=scenariosKey(uid)
      if(scenarioQuery.data)await queryClient.cancelQueries({queryKey:key})
      if(action==='delete'){
        await deleteScenario(uid,item.id,item.revision)
        queryClient.setQueryData<Scenario[]>(key,old=>old?.filter(v=>v.id!==item.id))
        if(scenario?.id===item.id)setScenario(null)
        setNotice('ลบสถานการณ์แล้ว')
        return
      }
      const saved=await saveScenario(uid,item)
      setScenario(saved)
      queryClient.setQueryData<Scenario[]>(key,old=>old?[saved,...old.filter(v=>v.id!==saved.id)]:undefined)
      if(!queryClient.getQueryData(key))await queryClient.invalidateQueries({queryKey:key})
      setNotice('บันทึกสถานการณ์แล้ว')
      if(action==='convert')navigate('/transactions?add='+(saved.kind==='income'?'income':'expense')+'&convert='+encodeURIComponent(saved.id))
    }catch(e){setError(dataError(e))}
    finally{setBusy(false)}
  }
  const result=useQuery({queryKey:planningKey(uid),queryFn:({signal})=>loadPlanning(uid,signal)})
  const scenarioQuery=useQuery({queryKey:scenariosKey(uid),queryFn:({signal})=>loadScenarios(uid,signal)})
  const currentEntries=useQuery({queryKey:transactionsKey(uid,currentMonth()),queryFn:({signal})=>loadMonth(uid,currentMonth(),signal)})
  const data=result.data
  const calculated=useMemo(()=>{
    try{return {events:data?buildOccurrences(data,workspace,today):new Map<string,Occurrence>(),error:null}}
    catch(error){return {events:new Map<string,Occurrence>(),error}}
  },[data,workspace,today])
  if(result.isPending)return <LoadingState title="กำลังโหลดแผนและรายการที่เกี่ยวข้อง…"/>
  if(result.isError||calculated.error||!data)return <LoadFailure title={calculated.error?'คำนวณยอดตามแผนไม่สำเร็จ':'โหลดข้อมูลแผนไม่สำเร็จ'}
    error={calculated.error??result.error} fetching={result.isFetching} retry={()=>void result.refetch()}/>
  if(currentEntries.isPending)return <LoadingState title="กำลังโหลดรายการรับจ่ายเดือนนี้…"/>
  if(currentEntries.isError)return <LoadFailure title="โหลดรายการสำหรับประมาณการไม่สำเร็จ" error={currentEntries.error}
    fetching={currentEntries.isFetching} retry={()=>void currentEntries.refetch()}/>
  const input=mergeEntries(data.entries,currentEntries.data)
  const baseline=forecastDetails(forecastPreview(calculated.events,input,workspace.finance,today,horizon,data.financeHistory),data,calculated.events,workspace)
  const comparison:{detail:MonthDetail;month:string;before:number;after:number;surplus:number;financing:number;cumulative:number;target:number|null}[]=[]
  let scenarioError=''
  if(scenario){
    try{
      const checked=validatedScenario(scenario)
      const simulated=applyScenario(data,checked,calculated.events,today)
      const projected=buildOccurrences(simulated,workspace,today,shiftMonth(currentMonth(),horizon-1))
      const after=forecastDetails(forecastPreview(projected,mergeEntries(simulated.entries,currentEntries.data),workspace.finance,today,horizon,data.financeHistory),simulated,projected,workspace)
      let cumulative=0
      const date=String(scenario.payload.date??scenario.payload.first??today)
      for(const [i,row] of baseline.entries()){
        const futureLoan=date>today&&date.startsWith(row.month)?scenarioProceeds(scenario):0
        const financing=after[i].financing+futureLoan
        const before=row.remaining+row.financing
        const net=after[i].remaining+financing
        cumulative+=net-before
        comparison.push({detail:{...after[i],financing},month:row.month,before,after:net,surplus:after[i].remaining,financing,cumulative,target:row.target})
      }
    }catch(error){scenarioError=dataError(error)}
  }
  const minimum=baseline.reduce((low,row)=>row.remaining<low.remaining?row:low,baseline[0])
  const negative=baseline.find(row=>row.remaining<0)
  return <>
    <header className="page-heading section-banner plan-heading"><div><h1>แผนการเงิน</h1><p>วิเคราะห์ประมาณการและทดลองสถานการณ์ โดยไม่เปลี่ยนข้อมูลจริง</p></div><div className="heading-actions"><Link className="button" to="/transactions?tab=due">ไปที่รอชำระ</Link><button className="button primary" onClick={e=>{returnFocus.current=e.currentTarget;setEditing(null);setWhatIf(true)}}><Calculator size={18}/>ทดลองแผน</button></div></header>
    {error&&<p role="alert" className="error-text">{error}</p>}
    {notice&&<p className="success-text" role="status">{notice}</p>}
    <IncomeHistory uid={uid} today={today}/>
    <section className="panel"><div className="panel-head"><h2>ประมาณการจากข้อมูลจริง</h2><button type="button" className="button compact" onClick={()=>setHorizon(horizon===6?12:6)}>{horizon===6?'ดู 12 เดือน':'ดู 6 เดือน'}</button></div>
      <div className="fc-low small">
        <div>เงินเหลือก่อนรวมเงินกู้ต่ำสุดใน {horizon} เดือน
          <p className="muted">{monthLabel(minimum.month)}</p>
        </div>
        <strong className={minimum.remaining<0?'expense-text':''}>{money(minimum.remaining)}</strong>
      </div>
      {negative&&<p className="small expense-text">เริ่มติดลบ {monthLabel(negative.month)}</p>}
      {baseline.map((row,i)=><details className="fc-month" key={row.month}>
        <summary><span><strong>{monthLabel(row.month)}</strong><Ending row={row}/></span>
          <span>รายรับคาดการณ์ <b>{money(row.income)}</b></span>
          <span>เงินออก <b>{money(row.out)}</b></span>
          <span>เงินเหลือ <b className={row.remaining<0?'expense-text':''}>{money(row.remaining)}</b></span>
        </summary>
        <MonthBreakdown row={row} previous={baseline[i-1]} workspace={workspace}/>
      </details>)}
    </section>
    {scenario&&<section ref={comparisonPanel} tabIndex={-1} aria-label={'ผลจำลอง '+scenario.name} className="panel"><div className="panel-head"><h2>ผลจำลอง · {scenario.name}</h2><button className="button compact" onClick={closeComparison}>ปิดผลจำลอง</button></div>
      {scenarioError?<div role="alert"><p className="error-text">{scenarioError}</p><button className="button compact" disabled={!!scenario.convertedId} onClick={()=>{setEditing(scenario);setWhatIf(true)}}>แก้ไขสถานการณ์</button></div>:comparison.length?<><p className="muted small">ติดลบ {comparison.filter(r=>r.after<0).length} เดือน · ต่ำกว่าเป้า {comparison.filter(r=>r.target!==null&&r.surplus<r.target).length} เดือน</p><div className="fc-comparison"><table><caption>เลือกเดือนเพื่อดูผลจำลอง · กระแสเงินสดสุทธิรวมเงินกู้ เป้าเงินเหลือคิดก่อนรวมเงินกู้</caption><thead><tr><th>เดือน</th><th>ปัจจุบัน</th><th>หลังทดลอง</th><th>ผลต่าง</th><th>ผลต่างสะสม</th></tr></thead><tbody>{comparison.map((r,i)=><Fragment key={r.month}><tr><td><button type="button" aria-expanded={expanded===r.month} onClick={()=>setExpanded(expanded===r.month?'':r.month)}>{monthLabel(r.month)} {expanded===r.month?'▴':'▾'}</button><Ending row={r.detail}/></td><td>{money(r.before)}</td><td className={r.after<0?'expense-text':''}>{money(r.after)}{r.financing!==0&&<p className="small">ก่อนรวมเงินกู้ {money(r.surplus)} · เงินกู้สุทธิ {money(r.financing)}</p>}</td><td>{money(r.after-r.before)}</td><td>{money(r.cumulative)}</td></tr>
        {expanded===r.month&&<tr className="fc-expanded"><td colSpan={5}><MonthBreakdown row={r.detail} base={baseline[i]} previous={comparison[i-1]?.detail} workspace={workspace}/></td></tr>}
      </Fragment>)}</tbody></table></div>
      <div className="heading-actions"><button className="button" type="button" disabled={busy||!!scenario.convertedId} onClick={()=>void persist(scenario,'save')}>บันทึกสถานการณ์</button><button className="button" type="button" disabled={busy||!!scenario.convertedId} onClick={()=>{setEditing(scenario);setWhatIf(true)}}>แก้ไขสถานการณ์</button>{scenario.kind!=='settlement'&&!scenario.convertedId&&<button className="button primary" type="button" disabled={busy} onClick={()=>void persist(scenario,'convert')}>สร้างรายการจริง</button>}{scenario.kind==='settlement'&&<p className="small muted">การปิดหนี้จำลองยังแปลงเป็นรายการจริงอัตโนมัติไม่ได้</p>}</div></>:<p>กำลังโหลดรายการเดือนนี้…</p>}
    </section>}
    {scenarioQuery.isPending&&<LoadingState title="กำลังโหลดสถานการณ์ที่บันทึกไว้…"/>}
    {scenarioQuery.isError&&<LoadFailure title="โหลดสถานการณ์ที่บันทึกไว้ไม่สำเร็จ" error={scenarioQuery.error}
      fetching={scenarioQuery.isFetching} retry={()=>void scenarioQuery.refetch()}/>}
    {scenarioQuery.isSuccess&&!scenarioQuery.data.length&&<p className="small muted">ยังไม่มีสถานการณ์ที่บันทึกไว้ เลือก “ทดลองแผน” เพื่อเปรียบเทียบกับแผนปัจจุบัน</p>}
    {scenarioQuery.isSuccess&&scenarioQuery.data.length>0&&<section className="panel"><h2>สถานการณ์ที่บันทึกไว้</h2>{scenarioQuery.data.map(item=><div className="overview-row" key={item.id}><div><strong>{item.name}</strong><p className="small muted">{item.convertedId?'สร้างรายการจริงแล้ว':'ยังไม่ถูกแปลงเป็นรายการจริง'}</p></div><div className="heading-actions"><button className="button compact" type="button" disabled={busy} onClick={e=>{returnFocus.current=e.currentTarget;setError('');compare(item)}}>เปรียบเทียบ</button><button className="button compact danger" type="button" disabled={busy} onClick={()=>void persist(item,'delete')}>ลบ</button></div></div>)}</section>}
    {whatIf&&<WhatIfEditor workspace={workspace} planning={data} original={editing??undefined} onClose={()=>setWhatIf(false)} onScenario={next=>{compare(next);setWhatIf(false);setNotice('เปรียบเทียบสถานการณ์แล้ว โดยยังไม่เปลี่ยนข้อมูลจริง')}}/>}
  </>
}
