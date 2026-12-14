import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Search, Check } from 'lucide-react'
import { useAnchoredPopover } from './useAnchoredPopover'

export type SelectOption={value:string;label:string;search?:string}
const normalize=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase('th-TH')
export function SearchSelect({label,value,options,onChange,placeholder='เลือก',disabled=false,required=false}:{label:string;value:string;options:SelectOption[];onChange:(value:string)=>void;placeholder?:string;disabled?:boolean;required?:boolean}){
  const id=useId()
  const {trigger,popup,open,setOpen,close}=useAnchoredPopover(disabled,{minWidth:200,maxHeight:286})
  const searchInput=useRef<HTMLInputElement>(null)
  const focusSearch=useRef(false)
  const [search,setSearch]=useState('')
  const [active,setActive]=useState(0)
  const words=normalize(search).split(/\s+/).filter(Boolean)
  const matches=options.filter(option=>words.every(word=>normalize(option.label+' '+(option.search??'')).includes(word)))
  const selected=options.find(option=>option.value===value)
  const index=Math.min(active,Math.max(0,matches.length-1))
  useLayoutEffect(()=>{
    if(open)(focusSearch.current?searchInput.current:popup.current)?.focus({preventScroll:true})
  },[open,popup])
  function choose(next:string){onChange(next);close()}
  function toggle(keyboard:boolean){
    if(open){close();return}
    focusSearch.current=keyboard||window.matchMedia('(pointer: fine)').matches
    setSearch('')
    setActive(Math.max(0,options.findIndex(option=>option.value===value)))
    setOpen(true)
  }
  function scrollToOption(next:number){
    const panel=popup.current
    const option=document.getElementById(id+'-option-'+next)
    if(!panel||!option)return
    const {top,bottom}=option.getBoundingClientRect()
    const visibleTop=searchInput.current?.parentElement?.getBoundingClientRect().bottom??panel.getBoundingClientRect().top
    const visibleBottom=panel.getBoundingClientRect().bottom
    if(top<visibleTop)panel.scrollBy(0,top-visibleTop)
    else if(bottom>visibleBottom)panel.scrollBy(0,bottom-visibleBottom)
  }
  return <div className="field select-field" onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false)}} onKeyDown={event=>{if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}}}>
    <span id={id+'-label'}>{label}{required?' *':''}</span>
    <button type="button" ref={trigger} className="select-trigger" disabled={disabled} aria-labelledby={id+'-label '+id+'-value'} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id+'-list':undefined} onClick={event=>toggle(event.detail===0)} onKeyDown={event=>{if(event.key==='ArrowDown'&&!open){event.preventDefault();toggle(true)}}}>
      <span id={id+'-value'} className={selected?'':'muted'}>{selected?.label??placeholder}</span><ChevronDown size={17}/>
    </button>
    {open&&<div className="anchored-popup select-popup" ref={popup} popover="auto" tabIndex={-1}>
      <div>
        <div className="select-search">
          <Search size={16}/>
          <input ref={searchInput} type="search" role="combobox" aria-label={'ค้นหา '+label} aria-expanded="true" aria-controls={id+'-list'} aria-autocomplete="list"
            aria-activedescendant={matches.length?id+'-option-'+index:undefined} value={search} placeholder="ค้นหา…"
            onChange={event=>{
              setSearch(event.target.value)
              setActive(0)
              popup.current?.scrollTo(0,0)
            }}
            onKeyDown={event=>{
              if(event.key==='ArrowDown'||event.key==='ArrowUp'){
                event.preventDefault()
                const next=Math.max(0,Math.min(matches.length-1,index+(event.key==='ArrowDown'?1:-1)))
                setActive(next)
                scrollToOption(next)
              }
              if(event.key==='Enter'){
                event.preventDefault()
                if(matches[index])choose(matches[index].value)
              }
            }}
          />
        </div>
        <div id={id+'-list'} role="listbox" aria-labelledby={id+'-label'} className="select-options">
          {matches.map((option,i)=><button type="button" tabIndex={-1} role="option" aria-selected={option.value===value} id={id+'-option-'+i} key={option.value} className={'select-option'+(index===i?' highlighted':'')} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option.value)}><span>{option.label}</span>{option.value===value&&<Check size={16}/>}</button>)}
          {!matches.length&&<p className="small muted select-empty">ไม่พบรายการ</p>}
        </div>
      </div>
    </div>}
  </div>
}
