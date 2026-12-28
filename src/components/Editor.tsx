import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { X } from 'lucide-react'
import { dataError } from '../lib/errors'

export function Editor({title,description,children,onClose,onSave,summary,saveLabel='บันทึก',saveDisabled=false,onBack,onNext}:{
  title:string;description?:string;children:ReactNode;onClose:()=>void;onSave:()=>Promise<void>;summary?:ReactNode;saveLabel?:string
  saveDisabled?:boolean;onBack?:()=>void;onNext?:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const titleId=useId()
  const lock=useRef(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const errorRef=useRef<HTMLParagraphElement>(null)
  useEffect(()=>{
    if(!error)return
    errorRef.current?.focus()
    errorRef.current?.scrollIntoView({block:'nearest'})
  },[error])
  useEffect(()=>{
    const opener=document.activeElement instanceof HTMLElement?document.activeElement:null
    const element=dialog.current;element?.showModal()
    element?.querySelector<HTMLInputElement>('[data-initial-focus]')?.focus({preventScroll:true})
    return()=>{element?.close();opener?.focus({preventScroll:true})}
  },[])
  async function submit(event:FormEvent){
    event.preventDefault();if(lock.current||saveDisabled||onNext)return
    lock.current=true;setBusy(true);setError('')
    try{await onSave();onClose()}catch(error){setError(dataError(error));lock.current=false;setBusy(false)}
  }
  return <dialog className="editor" ref={dialog} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();if(!lock.current)onClose()}}>
    <form onSubmit={submit} onInvalid={event=>{if(event.target instanceof HTMLElement){const details=event.target.closest('details');if(details)details.open=true}}}>
      <header className="editor-header"><div><h2 id={titleId}>{title}</h2>{description&&<p className="muted">{description}</p>}</div><button className="icon-button" type="button" aria-label="ปิด" disabled={busy} onClick={onClose}><X size={21}/></button></header>
      <div className="editor-body"><fieldset disabled={busy}>{children}</fieldset>{error&&<p ref={errorRef} tabIndex={-1} className="error-text" role="alert">{error}</p>}</div>
      <footer className="editor-footer">{summary}
        <button type="button" className="button" onClick={onBack?()=>{setError('');onBack()}:onClose} disabled={busy}>{onBack?'ย้อนกลับ':'ยกเลิก'}</button>
        {onNext?<button className="button primary" type="button" onClick={()=>{setError('');onNext()}} disabled={busy||saveDisabled}>{saveLabel}</button>:
          <button className="button primary" type="submit" aria-busy={busy} disabled={busy||saveDisabled}>{busy?'กำลังบันทึก…':saveLabel}</button>}
      </footer>
    </form>
  </dialog>
}
