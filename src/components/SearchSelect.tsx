import { ShowFieldErrors } from './fieldValidation'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ChevronDown, Search, Check } from 'lucide-react'
import { useAnchoredPopover } from './useAnchoredPopover'

export type SelectOption={value:string;label:string;search?:string;disabled?:boolean}
const normalize=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase('th-TH')
export function SearchSelect({label,value,options,onChange,placeholder='เลือก',disabled=false,required=false,searchable=true}:{label:string;value:string;options:SelectOption[];onChange:(value:string)=>void;placeholder?:string;disabled?:boolean;required?:boolean;searchable?:boolean}){
  const id=useId()
  const missing=required&&!disabled&&!options.some(option=>option.value===value&&value&&!option.disabled)
  const invalid=useContext(ShowFieldErrors)&&missing
  const {trigger,popup,open,setOpen,close}=useAnchoredPopover(disabled,{minWidth:200,maxHeight:286})
  const searchInput=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const focusSearch=useRef(false)
  const typeahead=useRef({text:'',time:0})
  const [search,setSearch]=useState('')
  const [active,setActive]=useState(0)
  const words=normalize(search).split(/\s+/).filter(Boolean)
  const matches=words.length?options.filter(option=>words.every(word=>normalize(option.label+' '+(option.search??'')).includes(word))):options
  const enabled=matches.filter(option=>!option.disabled)
  const selected=options.find(option=>option.value===value)
  const index=Math.min(active,Math.max(0,enabled.length-1))
  const activeOption=enabled[index]
  const activeId=activeOption?id+'-option-'+matches.indexOf(activeOption):undefined

  useLayoutEffect(()=>{
    if(!open)return
    const target=focusSearch.current?searchInput.current:searchable?popup.current:list.current
    target?.focus({preventScroll:true})
  },[open,popup,searchable])
  useLayoutEffect(()=>{
    const panel=popup.current
    const option=activeId?document.getElementById(activeId):null
    if(!open||!panel||!option)return
    const {top,bottom}=option.getBoundingClientRect()
    const bounds=panel.getBoundingClientRect()
    const visibleTop=searchInput.current?.parentElement?.getBoundingClientRect().bottom??bounds.top
    if(top<visibleTop)panel.scrollBy(0,top-visibleTop)
    else if(bottom>bounds.bottom)panel.scrollBy(0,bottom-bounds.bottom)
  },[activeId,open,popup])

  function choose(option:SelectOption){
    if(option.disabled)return
    onChange(option.value)
    close()
  }
  function toggle(keyboard:boolean){
    if(open){close();return}
    focusSearch.current=searchable&&(keyboard||window.matchMedia('(pointer: fine)').matches)
    typeahead.current={text:'',time:0}
    setSearch('')
    setActive(Math.max(0,options.filter(option=>!option.disabled).findIndex(option=>option.value===value)))
    setOpen(true)
  }
  function handleOptionsKey(event:KeyboardEvent){
    const last=Math.max(0,enabled.length-1)
    const key=!searchable&&event.key===' '?'Enter':event.key
    switch(key){
      case 'ArrowDown':event.preventDefault();setActive(Math.min(last,index+1));return
      case 'ArrowUp':event.preventDefault();setActive(Math.max(0,index-1));return
      case 'Home':if(!searchable){event.preventDefault();setActive(0)}return
      case 'End':if(!searchable){event.preventDefault();setActive(last)}return
      case 'Enter':event.preventDefault();if(activeOption)choose(activeOption);return
    }
    if(searchable||event.key.length!==1||event.ctrlKey||event.metaKey||event.altKey||event.nativeEvent.isComposing)return
    const now=Date.now()
    const text=(now-typeahead.current.time<700?typeahead.current.text:'')+normalize(event.key)
    typeahead.current={text,time:now}
    const start=text.length===1?index+1:index
    const offset=[...enabled.slice(start),...enabled.slice(0,start)].findIndex(option=>normalize(option.label).startsWith(text))
    if(offset>=0)setActive((start+offset)%enabled.length)
  }
  return <div className="field select-field" onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false)}} onKeyDown={event=>{if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}}}>
    <span id={id+'-label'}>{label}{required?' *':''}</span>
    <button type="button" ref={trigger} data-field-error={missing||undefined} aria-invalid={invalid||undefined} aria-describedby={invalid?id+'-error':undefined} className="select-trigger" disabled={disabled} aria-labelledby={id+'-label '+id+'-value'} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id+'-list':undefined} onClick={event=>toggle(event.detail===0)} onKeyDown={event=>{if((event.key==='ArrowDown'||event.key==='ArrowUp')&&!open){event.preventDefault();toggle(true)}}}>
      <span id={id+'-value'} className={selected?'':'muted'}>{selected?.label??placeholder}</span><ChevronDown size={17}/>
    </button>
    {invalid&&<span id={id+'-error'} className="amount-error" role="alert">กรุณาเลือก{label}</span>}
    {open&&<div className="anchored-popup select-popup" ref={popup} popover="auto" tabIndex={-1}>
      <div>
        {searchable&&<div className="select-search">
          <Search size={16}/>
          <input ref={searchInput} type="search" role="combobox" aria-label={'ค้นหา '+label} aria-expanded="true" aria-controls={id+'-list'} aria-autocomplete="list"
            aria-activedescendant={activeId} value={search} placeholder="ค้นหา…"
            onChange={event=>{
              setSearch(event.target.value)
              setActive(0)
              popup.current?.scrollTo(0,0)
            }}
            onKeyDown={handleOptionsKey}
          />
        </div>}
        <div id={id+'-list'} ref={list} role="listbox" aria-labelledby={id+'-label'} className="select-options"
          tabIndex={searchable?undefined:-1} aria-activedescendant={searchable?undefined:activeId} onKeyDown={searchable?undefined:handleOptionsKey}>
          {matches.map((option,i)=><button type="button" tabIndex={-1} role="option" aria-selected={option.value===value} disabled={option.disabled} id={id+'-option-'+i} key={option.value} className={'select-option'+(activeOption===option?' highlighted':'')} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option)}><span>{option.label}</span>{option.value===value&&<Check size={16}/>}</button>)}
        </div>
        <p className="small muted select-empty" role="status">{matches.length?'':'ไม่พบรายการ'}</p>
      </div>
    </div>}
  </div>
}
