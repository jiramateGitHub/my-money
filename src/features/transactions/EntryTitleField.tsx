import { useId, useLayoutEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { useAnchoredPopover } from '../../components/useAnchoredPopover'
import { linked, normalizeTitle, sortEntries, type Entry } from './domain'

export type TitleHistory={history:Entry[];loadHistory?:()=>void;historyLoading?:boolean;historyMessage?:string}

export function EntryTitleField({value,onChange,type,history,loadHistory,historyLoading,historyMessage,required=false,placeholder,label=required?'ชื่อรายการ':'ชื่อรายการ (ไม่บังคับ)',initialFocus=false}:TitleHistory&{
  value:string;onChange:(value:string)=>void;type:Entry['type'];required?:boolean;placeholder?:string;label?:string;initialFocus?:boolean
}){
  const id=useId()
  const [browse,setBrowse]=useState(false)
  const [active,setActive]=useState(-1)
  const titles=useMemo(()=>{
    const seen=new Set<string>()
    return sortEntries(history.filter(entry=>entry.type===type&&entry.status==='settled'&&!entry.deletedAt&&!linked(entry))).flatMap(entry=>{
      const key=normalizeTitle(entry.title)
      if(!key||seen.has(key))return []
      seen.add(key)
      return [{key,title:entry.title}]
    })
  },[history,type])
  const query=normalizeTitle(value)
  const matches=(browse?titles:titles.filter(({key})=>key!==query&&key.includes(query))).slice(0,8)
  const {trigger,popup,open,setOpen,close}=useAnchoredPopover<HTMLInputElement>(!browse&&!matches.length,{minWidth:200,maxHeight:280})
  const option=active>=0?matches[active]:undefined
  const activeId=open&&option?id+'-option-'+active:undefined

  useLayoutEffect(()=>{
    const panel=popup.current
    const option=activeId?document.getElementById(activeId):null
    if(!panel||!option)return
    const bounds=panel.getBoundingClientRect(),rect=option.getBoundingClientRect()
    if(rect.top<bounds.top)panel.scrollBy(0,rect.top-bounds.top)
    else if(rect.bottom>bounds.bottom)panel.scrollBy(0,rect.bottom-bounds.bottom)
  },[activeId,popup])

  function showHistory(index=-1){
    trigger.current?.focus({preventScroll:true})
    setBrowse(true)
    setActive(index)
    setOpen(true)
    loadHistory?.()
  }
  function choose(title:string){
    onChange(title)
    close()
  }
  function handleKey(event:KeyboardEvent<HTMLInputElement>){
    if(event.nativeEvent.isComposing)return
    if(event.key==='Escape'&&open){
      event.preventDefault()
      event.stopPropagation()
      close()
    }else if(event.key==='Enter'&&open&&option){
      event.preventDefault()
      choose(option.title)
    }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault()
      const last=matches.length-1
      if(!open)showHistory(event.key==='ArrowDown'?0:Math.min(titles.length,8)-1)
      else setActive(event.key==='ArrowDown'?Math.min(last,active+1):active<0?last:Math.max(0,active-1))
    }
  }
  return <div className="field full" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false)}}>
    <label htmlFor={id} className={required?'required-label':undefined}>{label}</label>
    <div className={'entry-title-control'+(value?' has-value':'')}>
      <input id={id} ref={trigger} required={required} maxLength={120} value={value} placeholder={placeholder} autoComplete="off"
        data-initial-focus={initialFocus?'':undefined} role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open?id+'-list':undefined} aria-activedescendant={activeId} onKeyDown={handleKey}
        onChange={event=>{onChange(event.target.value);setBrowse(false);setActive(-1);setOpen(!!event.target.value.trim())}}/>
      <div className="entry-title-buttons">
        {value&&<button className="icon-button" aria-label="ล้างชื่อ" type="button" onClick={()=>{onChange('');close()}}><X size={17}/></button>}
        <button className="icon-button" aria-label="เลือกจากประวัติ" type="button" onMouseDown={event=>event.preventDefault()}
          onClick={()=>{if(open&&browse)close();else showHistory()}}><ChevronDown size={17}/></button>
      </div>
    </div>
    {open&&<div className="anchored-popup entry-title-popup" popover="auto" ref={popup}>
      <div>
        <div id={id+'-list'} role="listbox" aria-label="ชื่อจากประวัติ" className="select-options">
          {matches.map(({key,title},i)=><button type="button" tabIndex={-1} key={key} role="option" aria-selected={active===i}
            id={id+'-option-'+i} className={'select-option'+(active===i?' highlighted':'')} onMouseDown={event=>event.preventDefault()}
            onClick={()=>choose(title)}>{title}</button>)}
        </div>
        {browse&&(historyLoading||historyMessage||!matches.length)&&<p className="small muted select-empty" role="status">{historyLoading?'กำลังโหลดชื่อจากประวัติ…':historyMessage||'ยังไม่มีชื่อจากประวัติ พิมพ์ชื่อเองได้เลย'}</p>}
      </div>
    </div>}
  </div>
}
