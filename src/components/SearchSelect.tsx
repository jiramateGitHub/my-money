import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Search, Check } from 'lucide-react'

export type SelectOption={value:string;label:string;search?:string}
const normalize=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase('th-TH')
export function SearchSelect({label,value,options,onChange,placeholder='เลือก',disabled=false,required=false}:{label:string;value:string;options:SelectOption[];onChange:(value:string)=>void;placeholder?:string;disabled?:boolean;required?:boolean}){
  const id=useId()
  const trigger=useRef<HTMLButtonElement>(null)
  const popup=useRef<HTMLDivElement>(null)
  const [open,setOpen]=useState(false)
  const [search,setSearch]=useState('')
  const [active,setActive]=useState(0)
  const words=normalize(search).split(/\s+/).filter(Boolean)
  const matches=options.filter(option=>words.every(word=>normalize(option.label+' '+(option.search??'')).includes(word)))
  const selected=options.find(option=>option.value===value)
  const index=Math.min(active,Math.max(0,matches.length-1))
  useEffect(()=>{if(open)popup.current?.scrollIntoView({block:'nearest'})},[open])
  function close(){setOpen(false);trigger.current?.focus()}
  function choose(next:string){onChange(next);close()}
  function toggle(){if(open){close();return}setSearch('');setActive(Math.max(0,options.findIndex(option=>option.value===value)));setOpen(true)}
  return <div className="field select-field" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false)}}>
    <span id={id+'-label'}>{label}{required?' *':''}</span>
    <button type="button" ref={trigger} className="select-trigger" disabled={disabled} aria-labelledby={id+'-label '+id+'-value'} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id+'-list':undefined} onClick={toggle} onKeyDown={event=>{if(event.key==='ArrowDown'&&!open){event.preventDefault();toggle()}}}>
      <span id={id+'-value'} className={selected?'':'muted'}>{selected?.label??placeholder}</span><ChevronDown size={17}/>
    </button>
    {open&&!disabled&&<div className="select-popup" ref={popup}>
      <div className="select-search"><Search size={16}/><input autoFocus type="search" role="combobox" aria-label={'ค้นหา '+label} aria-expanded="true" aria-controls={id+'-list'} aria-autocomplete="list" aria-activedescendant={matches.length?id+'-option-'+index:undefined} value={search} placeholder="ค้นหา…" onChange={event=>{setSearch(event.target.value);setActive(0)}} onKeyDown={event=>{
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();const next=Math.max(0,Math.min(matches.length-1,index+(event.key==='ArrowDown'?1:-1)));setActive(next)
          document.getElementById(id+'-option-'+next)?.scrollIntoView({block:'nearest'})
        }
        if(event.key==='Enter'){event.preventDefault();if(matches[index])choose(matches[index].value)}
      }}/></div>
      <div id={id+'-list'} role="listbox" aria-labelledby={id+'-label'} className="select-options">
        {matches.map((option,i)=><button type="button" tabIndex={-1} role="option" aria-selected={option.value===value} id={id+'-option-'+i} key={option.value} className={'select-option'+(index===i?' highlighted':'')} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option.value)}><span>{option.label}</span>{option.value===value&&<Check size={16}/>}</button>)}
        {!matches.length&&<p className="small muted select-empty">ไม่พบรายการ</p>}
      </div>
    </div>}
  </div>
}
