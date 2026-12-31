import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ShowFieldErrors } from './fieldValidation'
import { X } from 'lucide-react'
import { dataError } from '../lib/errors'

export function Editor({title,description,children,onClose,onDismiss,onSave,summary,saveLabel='บันทึก',saveDisabled=false,onBack,onNext,discardMessage,validateFields}:{
  title:string;description?:string;children:ReactNode;onClose:()=>void;onDismiss?:()=>void;onSave:()=>Promise<void>;summary?:ReactNode;saveLabel?:string
  discardMessage?:string;validateFields?:boolean;saveDisabled?:boolean;onBack?:()=>void;onNext?:()=>void
}){
  const [historyIndex]=useState(()=>window.history.state?.idx)
  useEffect(()=>{
    if(!discardMessage)return
    function onExit(event:BeforeUnloadEvent){
      event.preventDefault()
      event.returnValue=true
    }
    window.addEventListener('beforeunload',onExit)
    return()=>window.removeEventListener('beforeunload',onExit)
  },[discardMessage])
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
    const origin=window.location.hash.split('?')[0]
    const opener=document.activeElement instanceof HTMLElement?document.activeElement:null
    const element=dialog.current;element?.showModal()
    const input=element?.querySelector<HTMLInputElement>('[data-initial-focus]')
    input?.focus({preventScroll:true})
    const body=element?.querySelector('.editor-body')
    const reveal=()=>{
      const field=document.activeElement
      if(!body||!field||!body.contains(field))return
      const rect=field.getBoundingClientRect(), bounds=body.getBoundingClientRect()
      if(rect.top<bounds.top||rect.bottom>bounds.bottom){
        const group=field.closest('.field')
        const target=group&&group.clientHeight<=body.clientHeight?group:field
        target.scrollIntoView({block:'center'})
      }
    }
    const observer=new ResizeObserver(reveal)
    if(body)observer.observe(body)
    reveal()
    return()=>{
      observer.disconnect()
      element?.close()
      if(origin===window.location.hash.split('?')[0]&&opener?.isConnected)opener.focus({preventScroll:true})
    }
  },[])
  const [attempted,setAttempted]=useState(false)
  function dismiss(){
    if(lock.current||(discardMessage&&!confirm(discardMessage)))return
    if(onDismiss){
      dialog.current?.close()
      onDismiss()
    }else onClose()
  }
  async function submit(event:FormEvent){
    event.preventDefault();if(lock.current||saveDisabled||onNext)return
    const invalid=validateFields&&dialog.current?.querySelector<HTMLElement>('[data-field-error]')
    if(invalid){
      setError('')
      setAttempted(true)
      invalid.closest('details')?.setAttribute('open','')
      invalid.focus()
      invalid.scrollIntoView({block:'center'})
      return
    }
    lock.current=true;setBusy(true);setError('')
    try{await onSave();onClose()}catch(error){setError(dataError(error));lock.current=false;setBusy(false)}
  }
  return <dialog className="editor" ref={dialog} data-discard={discardMessage} data-history-index={historyIndex} aria-labelledby={titleId} onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation()}} onCancel={event=>{event.preventDefault();dismiss()}}>
    <form onSubmit={submit} onInvalid={event=>{if(event.target instanceof HTMLElement){const details=event.target.closest('details');if(details)details.open=true}}}>
      <header className="editor-header"><div><h2 id={titleId}>{title}</h2>{description&&<p className="muted">{description}</p>}</div><button className="icon-button" type="button" aria-label="ปิด" disabled={busy} onClick={dismiss}><X size={21}/></button></header>
      <div className="editor-body">{description&&<p className="editor-description muted">{description}</p>}<fieldset disabled={busy}><ShowFieldErrors value={attempted}>{children}</ShowFieldErrors></fieldset>{error&&<p ref={errorRef} tabIndex={-1} className="error-text" role="alert">{error}</p>}</div>
      <footer className="editor-footer">{summary}
        <span className="sr-only" aria-live="polite">{busy?'กำลังบันทึก…':''}</span>
        <button type="button" className="button" onClick={onBack?()=>{setError('');onBack()}:dismiss} disabled={busy}>{onBack?'ย้อนกลับ':'ยกเลิก'}</button>
        {onNext?<button className="button primary" type="button" onClick={()=>{setError('');onNext()}} disabled={busy||saveDisabled}>{saveLabel}</button>:
          <button className="button primary" type="submit" aria-busy={busy} disabled={busy||saveDisabled}>{busy?'กำลังบันทึก…':saveLabel}</button>}
      </footer>
    </form>
  </dialog>
}
