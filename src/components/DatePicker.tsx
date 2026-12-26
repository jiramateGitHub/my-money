import { useId, useLayoutEffect, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { bangkokToday, dateAt, dateLabel, monthLabel, shiftMonth } from '../lib/dates'
import { useAnchoredPopover } from './useAnchoredPopover'

const monthName = new Intl.DateTimeFormat('th-TH',{month:'long',timeZone:'UTC'})

export function DatePicker({label,value,onChange,mode='date',disabled=false,min,max,clearable=false}:{label:string;value:string;onChange:(value:string)=>void;mode?:'date'|'month';disabled?:boolean;min?:string;max?:string;clearable?:boolean}){
  const id=useId()
  const {trigger,popup,open,setOpen,close}=useAnchoredPopover(disabled,{minWidth:364,maxWidth:380,centerIfClipped:true})
  const format=mode==='date'?'วัน/เดือน/ปี ค.ศ.':'เดือน/ปี ค.ศ.'
  const [manual,setManual]=useState('')
  const [manualError,setManualError]=useState(false)
  const [view,setView]=useState(value.slice(0,7)||bangkokToday().slice(0,7))
  const today=bangkokToday()
  const current=mode==='date'?today:today.slice(0,7)
  const first=new Date(view+'-01T00:00:00Z').getUTCDay()
  const count=Number(dateAt(view,31).slice(-2))
  useLayoutEffect(()=>{if(open)popup.current?.focus({preventScroll:true})},[open,popup])
  const outside=(date:string)=>Boolean((min&&date<min)||(max&&date>max))
  function choose(next:string){if(outside(next))return;onChange(next);close()}
  function applyManual(){
    const pattern=mode==='date'?/^\d{4}-\d{2}-\d{2}$/:/^\d{4}-\d{2}$/
    const input=manual.trim()
    const local=mode==='date'
      ? /^(\d{2})(\d{2})(\d{4})$/.exec(input) ?? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input)
      : /^(\d{2})(\d{4})$/.exec(input) ?? /^(\d{1,2})\/(\d{4})$/.exec(input)
    const next=local?local.slice(1).reverse().map(part=>part.padStart(2,'0')).join('-'):input
    const date=mode==='month'?next+'-01':next
    const parsed=new Date(date+'T00:00:00Z')
    if(!pattern.test(next)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||next.slice(0,4)<'1900'||outside(next)){setManualError(true);return}
    choose(next)
  }
  function toggle(){if(open){close();return}setView(value.slice(0,7)||today.slice(0,7));setManual(value.split('-').reverse().join('/'));setManualError(false);setOpen(true)}
  const year=Number(view.slice(0,4))
  return <div className="field date-field" onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false)}} onKeyDown={event=>{if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}}}>
    <span id={id+'-label'}>{label}</span>
    <button type="button" className="select-trigger" ref={trigger} disabled={disabled} aria-expanded={open} aria-haspopup="dialog" aria-labelledby={id+'-label '+id+'-value'} aria-controls={open?id+'-picker':undefined} onClick={toggle}><span id={id+'-value'}>{value?(mode==='date'?dateLabel(value):monthLabel(value)):mode==='date'?'เลือกวันที่':'เลือกเดือน'}</span><CalendarDays size={17}/></button>
    {open&&<div className="anchored-popup calendar-popup" id={id+'-picker'} ref={popup} popover="auto" role="dialog" aria-labelledby={id+'-label'} tabIndex={-1}>
      <div className="calendar-content">
        <div className="calendar-head"><button type="button" className="icon-button" aria-label="ก่อนหน้า" disabled={Boolean(min&&view<=min.slice(0,7))||year<=1900&&(mode==='month'||view.endsWith('-01'))} onClick={()=>setView(shiftMonth(view,mode==='date'?-1:-12))}><ChevronLeft size={18}/></button>
        <strong aria-live="polite">{mode==='date'?monthLabel(view):year}</strong><button type="button" className="icon-button" aria-label="ถัดไป" disabled={Boolean(max&&view>=max.slice(0,7))||year>=9999&&(mode==='month'||view.endsWith('-12'))} onClick={()=>setView(shiftMonth(view,mode==='date'?1:12))}><ChevronRight size={18}/></button></div>
        {mode==='date'?<><div className="calendar-grid">{['อา','จ','อ','พ','พฤ','ศ','ส'].map(day=><span className="weekday" key={day}>{day}</span>)}{Array.from({length:first},(_,i)=><span key={'blank'+i}/>)}{Array.from({length:count},(_,i)=>{const date=dateAt(view,i+1);return <button type="button" key={date} aria-current={date===today?'date':undefined} className={'calendar-day'+(date===value?' selected':'')+(date===today?' today':'')} aria-label={dateLabel(date)} aria-pressed={date===value} disabled={outside(date)} onClick={()=>choose(date)}>{i+1}</button>})}</div></>:<div className="calendar-months">{Array.from({length:12},(_,i)=>{const month=year+'-'+String(i+1).padStart(2,'0');return <button type="button" className="calendar-day" aria-current={month===current?'date':undefined} key={month} aria-pressed={month===value} disabled={outside(month)} onClick={()=>choose(month)}>{monthName.format(new Date(month+'-01T00:00:00Z'))}</button>})}</div>}
        <div className="calendar-footer">
          <button type="button" className="button compact calendar-now" disabled={outside(current)} onClick={()=>choose(current)}>
            {mode==='date'?'วันนี้':'เดือนนี้'}
          </button>
          <input aria-label={'ระบุ '+label+' '+format} title={format} placeholder={format}
            type="text" inputMode="numeric" autoComplete="off" enterKeyHint="done"
            onFocus={event=>event.currentTarget.select()}
            aria-invalid={manualError} aria-describedby={manualError?id+'-error':undefined}
            value={manual} onChange={event=>{setManual(event.target.value);setManualError(false)}}
            onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();applyManual()}}}/>
          <button type="button" className="button primary compact" onClick={applyManual}>ใช้</button>
          {manualError&&<p id={id+'-error'} className="small error-text" role="alert">
            ตรวจสอบ{format} เช่น {mode==='date'?'25/12/2026':'12/2026'}
          </p>}
          {clearable&&<button type="button" className="button ghost compact date-clear" onClick={()=>{onChange('');close()}}>ไม่ระบุวันที่</button>}
        </div>
      </div>
    </div>}
  </div>
}
