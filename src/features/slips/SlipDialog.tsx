import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, Check, FileImage, LoaderCircle, RotateCw, ScanLine, ShieldCheck, X } from 'lucide-react'
import { bangkokToday, dateLabel } from '../../lib/dates'
import { money, parseMinor } from '../../lib/money'
import { dataError } from '../../lib/errors'
import type { Workspace } from '../settings/schema'
import type { Occurrence } from '../planning/domain'
import type { PlanningCommand } from '../planning/repository'
import type { EntryChange } from '../transactions/repository'
import { makeFields, suggestCategory, type Entry } from '../transactions/domain'
import { defaultTransferId } from '../transactions/entryPresentation'
import { EntryTitleField, type TitleHistory } from '../transactions/EntryTitleField'
import { bankNames, classify, referenceHash, type SlipRead } from './domain'
import { checkSlip } from './repository'
import './slips.css'

type Props=TitleHistory&{
  uid:string;workspace:Workspace;events:Occurrence[]
  save:(change:EntryChange)=>Promise<void>
  pay:(command:PlanningCommand)=>Promise<void>
  link:(hash:string,time:string,entry:Entry)=>Promise<void>
  check?:typeof checkSlip
  close:()=>void
}
type Item={id:string;url:string;file:File;reading:boolean;result?:SlipRead;error?:string}
type Reader=Awaited<ReturnType<typeof import('./read').openReader>>

export function SlipDialog(props:Props){
  const [items,setItems]=useState<Item[]>([])
  const [zoom,setZoom]=useState('')
  const [active,setActive]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const gallery=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null)
  const urls=useRef(new Set<string>())
  const queue=useRef(Promise.resolve())
  const reader=useRef<Reader|null>(null)
  function dismiss(){
    if(!busy&&(!items.length||confirm('ยังมีสลิป '+items.length+' ใบที่ตรวจไม่เสร็จ ต้องการปิดและทิ้งข้อมูลสลิปหรือไม่?')))props.close()
  }
  const current=items.find(i=>i.id===active)??items[0]
  useEffect(()=>{
    const el=dialog.current!,images=urls.current
    el.showModal()
    return ()=>{
      el.close()
      images.forEach(url=>URL.revokeObjectURL(url))
      images.clear()
      void reader.current?.close()
    }
  },[])
  function enqueue(item:Item,retry=false){
    const {id,url,file,result:previous}=item
    queue.current=queue.current.then(async()=>{
      if(!urls.current.has(url))return
      try{
        if(!reader.current)reader.current=await (await import('./read')).openReader()
        if(!urls.current.size){void reader.current.close();reader.current=null;return}
        if(!urls.current.has(url))return
        const result=await reader.current.read(file,retry?{previous}:undefined)
        setItems(old=>old.map(i=>i.id===id?{...i,result,reading:false,error:undefined}:i))
      }catch(err){
        const imageError=err instanceof Error&&err.message.startsWith('ใช้ภาพ')
        if(!imageError){
          const failed=reader.current
          reader.current=null
          void failed?.close()
        }
        const error=imageError?err.message:'อ่านรูปไม่ได้ ลองอ่านอีกครั้ง ตรวจการเชื่อมต่อ หรือใช้ภาพต้นฉบับ'
        setItems(old=>old.map(i=>i.id===id?{...i,error,reading:false}:i))
      }
    })
  }
  function retry(item:Item){
    if(busy||item.reading)return
    setItems(old=>old.map(i=>i.id===item.id?{...i,reading:true}:i))
    enqueue(item,true)
  }
  function add(files:FileList|null){
    if(busy||!files?.length)return
    const valid=Array.from(files).filter(f=>/^image\/(png|jpe?g|webp)$/i.test(f.type)&&f.size<=15*1024*1024)
    const incoming=valid.slice(0,10-urls.current.size)
    setMessage(incoming.length<files.length?'รับเฉพาะ JPG, PNG, WebP ไม่เกิน 15 MB ต่อรูป ครั้งละไม่เกิน 10 รูป':'')
    for(const file of incoming){
      const id=crypto.randomUUID(),url=URL.createObjectURL(file)
      urls.current.add(url)
      const item={id,url,file,reading:true}
      setItems(old=>[...old,item])
      enqueue(item)
    }
  }
  function remove(item:Item){
    URL.revokeObjectURL(item.url)
    urls.current.delete(item.url)
    setItems(old=>old.filter(i=>i.id!==item.id))
    setActive('')
  }
  function done(){
    remove(current)
    if(items.length===1)props.close()
    else setMessage('บันทึกแล้ว · ตรวจใบถัดไปได้เลย')
  }
  const buttons=<>
    <button type="button" className="button primary" disabled={busy} onClick={()=>gallery.current?.click()}><FileImage size={18}/>เลือกรูป</button>
    <button type="button" className="button" disabled={busy} onClick={()=>camera.current?.click()}><Camera size={18}/>ถ่ายรูป</button>
  </>
  return <dialog ref={dialog} className="editor slip-dialog" aria-label="อ่านสลิป KBank / KTB"
    onCancel={e=>{e.preventDefault();dismiss()}}
    onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files)}}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add(e.dataTransfer.files)}}>
    <header className="editor-header"><div><h2>อ่านสลิป KBank / KTB</h2><p className="muted">ตรวจยอดเงินก่อนบันทึกทีละใบ</p></div>
      <button type="button" className="icon-button" aria-label="ปิด" disabled={busy} onClick={dismiss}><X size={20}/></button></header>
    <input hidden ref={gallery} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={e=>{add(e.target.files);e.target.value=''}}/>
    <input hidden ref={camera} type="file" accept="image/*" capture="environment" onChange={e=>{add(e.target.files);e.target.value=''}}/>
    {!current?<div className="slip-drop">
      <ScanLine size={42}/><h3>วางสลิป K PLUS หรือ Krungthai NEXT</h3>
      <p>ลากไฟล์หรือกด Ctrl + V · สูงสุด 10 รูป</p>
      <div className="heading-actions">{buttons}</div>
      <small><ShieldCheck size={17}/> อ่านบนเครื่อง ไม่อัปโหลดหรือเก็บรูป</small>
    </div>:<>
      <div className="slip-strip">{items.map((i,n)=><button key={i.id} type="button" disabled={busy}
        aria-pressed={current.id===i.id} onClick={()=>{setActive(i.id);setZoom('')}}>
        {n+1} · {i.reading?'กำลังอ่าน':i.result?i.result.amount?money(parseMinor(i.result.amount)):'ตรวจยอด':'อ่านไม่ได้'}
      </button>)}{buttons}</div>
      {items.map((item,index)=>{
        const missing=item.result&&[!item.result.amount&&'ยอดเงิน',!item.result.date&&'วันที่'].filter(Boolean).join('และ')
        const readStatus=item.reading?<p className="slip-reading" role="status"><LoaderCircle className="animate-spin" size={17}/>
          {item.result||item.error?'กำลังอ่านสลิปอีกครั้ง…':'กำลังอ่านบนเครื่อง… ครั้งแรกอาจใช้เวลาสักครู่'}</p>:
          (item.error||missing)&&<div className="slip-read-status">
            <p role="status">{item.error||`อ่าน${missing}ไม่ออก กรอกเองหรือลองอ่านอีกครั้งได้`}</p>
            <button type="button" className="button compact" disabled={busy} onClick={()=>retry(item)}><RotateCw size={16}/>อ่านสลิปอีกครั้ง</button>
          </div>
        return <div className="slip-layout" key={item.id} hidden={item!==current}>
          <div className="slip-picture">
            {item===current&&<button type="button" className="slip-original" data-bank={item.result?.code} aria-expanded={zoom===item.id}
              onClick={()=>setZoom(zoom===item.id?'':item.id)}>
              <span><img alt="สลิปต้นฉบับ" src={item.url}/></span>
              <small>{zoom===item.id?'ย่อรูป':'ดูสลิปเต็มใบ'}</small>
            </button>}
            <button type="button" className="button compact" disabled={busy} onClick={()=>remove(item)}>นำรูปออก</button>
          </div>
          {item.result?<Review {...props} read={item.result} reading={item.reading} readStatus={readStatus} busy={busy} setBusy={setBusy} done={done} skip={()=>remove(item)}
            repeated={!!item.result.qr&&items.slice(0,index).some(i=>i.result?.code===item.result?.code&&i.result?.qr.toUpperCase()===item.result?.qr.toUpperCase())}/>:
            <div className="slip-loading">{readStatus}</div>}
        </div>
      })}
    </>}
    {message&&<p role="status" className="slip-message">{message}</p>}
  </dialog>
}

type Kind='income'|'expense'|'payment'|'self'
type ReviewProps=Props&{read:SlipRead;reading:boolean;readStatus:ReactNode;busy:boolean;setBusy:(busy:boolean)=>void;done:()=>void;skip:()=>void;repeated:boolean}
function Review({workspace:ws,history,loadHistory,historyLoading,historyMessage,events,read,reading,readStatus,uid,save,pay,link,check=checkSlip,busy,setBusy,done,skip,repeated}:ReviewProps){
  const predicted=classify(read.sender,read.payee,read.toBank)
  const sourceName=bankNames[read.code]
  const fallbackTitle='โอนเงิน '+sourceName
  const [kind,setKind]=useState<Kind>(predicted)
  const [amountDraft,setAmount]=useState<string>()
  const [dateDraft,setDate]=useState<string>()
  const amount=amountDraft??read.amount
  const date=dateDraft??read.date
  const [timeDraft,setTime]=useState<string>()
  const time=timeDraft??read.time
  const [ref,setRef]=useState(read.qr||read.printed)
  const [title,setTitle]=useState(read.payee.slice(0,120))
  const [category,setCategory]=useState('')
  const [sub,setSub]=useState('')
  const [trip,setTrip]=useState('')
  const banks=ws.methods.items.filter(m=>!m.archived&&m.kind==='bank')
  const pattern=read.code==='006'?/ktb|กรุงไทย|krung\s*thai/i:/kbank|กสิกร|kasikorn/i
  const matching=banks.filter(m=>pattern.test(m.name+' '+m.provider))
  const generic=banks.find(m=>m.id===defaultTransferId(ws)&&m.name.trim()==='โอนเงิน'&&!m.provider)
  const [bank,setBank]=useState(matching.length===1?matching[0].id:generic?.id??'')
  const [bill,setBill]=useState('')
  const [error,setError]=useState('')
  const [review,setReview]=useState<(Awaited<ReturnType<typeof checkSlip>>&{hash:string;minor:number})|null>(null)
  const [choice,setChoice]=useState('')
  const [id]=useState(()=>crypto.randomUUID())
  const lock=useRef(false)
  const normal=kind==='expense'||kind==='income'
  const suggestion=normal?suggestCategory(history,ws,kind,title):null
  const cat=category||suggestion?.categoryId||''
  const children=ws.categories.items.find(c=>c.id===cat)?.children.filter(c=>!c.archived)??[]
  const subId=category?sub:suggestion?.subcategoryId??''
  const bills=events.filter(e=>e.type==='expense'&&!e.historical&&!e.coveredBy&&!e.cancelled&&e.remaining>0&&['paylater','statement','installment','once','recurring','other'].includes(e.kind))
    .sort((a,b)=>Number(/tiktok/i.test(read.payee)&&/tiktok/i.test(b.name))-Number(/tiktok/i.test(read.payee)&&/tiktok/i.test(a.name))||a.due.localeCompare(b.due))
  const event=bills.find(e=>e.id===bill)
  const existing=review?.matches.find(m=>'link:'+m.id===choice)
  const blocked=read.foreign||repeated
  const label=kind==='payment'?'ชำระบิล':kind==='income'?'รายรับ':'รายจ่าย'
  async function submit(){
    if(lock.current||reading||blocked||kind==='self'||review?.duplicate)return
    lock.current=true;setBusy(true);setError('')
    try{
      const minor=parseMinor(amount)
      if(minor<=0)throw Error('ยอดเงินต้องมากกว่า 0 บาท')
      if(!review){
        const hash=await referenceHash(ref,read.code)
        const result=await check(uid,hash,date,minor)
        if(!result.duplicate&&!result.matches.length){
          if(normal&&!cat)throw Error('กรุณาเลือกหมวดหมู่')
          if(kind==='payment'&&!event)throw Error('เลือกบิลที่ต้องการชำระ หรืออัปเดตยอดในหน้ารับจ่ายก่อน')
          if(kind==='payment'&&event&&minor>event.remaining)throw Error('ยอดชำระเกินยอดคงเหลือ')
        }
        setChoice(result.matches.length?'':'new')
        setReview({...result,hash,minor})
        return
      }
      if(!choice)throw Error('เลือกวิธีจัดการรายการที่ยอดตรงกัน')
      const slip={slipHash:review.hash,...(time?{slipTime:time}:{})}
      if(existing)await link(review.hash,time,existing)
      else if(kind==='payment'){
        if(!event)throw Error('เลือกบิลที่ต้องการชำระ')
        await pay({kind:'payment',eventId:event.id,id,amount:minor,date,methodId:bank,...slip})
      }else{
        const fields=makeFields({type:kind,amountMinor:minor,date,title:title.trim()||fallbackTitle,paymentMethodId:bank,
          categoryId:cat,subcategoryId:subId||null,tripId:trip||null,status:'settled',treatment:'ordinary',note:''},ws)
        await save({id,fields:{...fields,...slip}})
      }
      done()
    }catch(err){setError(dataError(err));setReview(null)}finally{lock.current=false;setBusy(false)}
  }
  if(blocked)return <p className="slip-loading" role="alert">{repeated?'สลิปซ้ำกับใบก่อนหน้าในชุดนี้':'ไม่พบรูปแบบสลิป KBank หรือ KTB ที่รองรับ กรุณาตรวจรูปต้นฉบับ'}</p>
  return <form className="slip-review" onSubmit={e=>{e.preventDefault();void submit()}}>
    <fieldset disabled={busy}>
      {review?<div className="slip-confirm">
        <h3>{review.duplicate?'เคยบันทึกสลิปนี้แล้ว':'ตรวจสอบก่อนบันทึก'}</h3>
        <strong>{money(review.minor)}</strong>
        <p>{dateLabel(date)} {time} · {banks.find(m=>m.id===bank)?.name}</p>
        <p>{label} · {kind==='payment'?event?.name||'ยังไม่ได้เลือกบิล':title||fallbackTitle}</p>
        {normal&&<p>{ws.categories.items.find(c=>c.id===cat)?.name??'ยังไม่ได้เลือกหมวดหมู่'} {trip&&' · '+ws.trips.items.find(t=>t.id===trip)?.name}</p>}
        {event&&kind==='payment'&&<p>ครบกำหนด {dateLabel(event.due)} · {event.remaining>=review.minor?'เหลือหลังชำระ '+money(event.remaining-review.minor):'ยอดเกินคงเหลือ'}</p>}
        {review.duplicate?<p className="notice">เลขที่รายการนี้ถูกใช้แล้ว รวมถึงรายการที่ลบไปแล้ว ระบบจะไม่เพิ่มยอดซ้ำ</p>:
          review.matches.length?<><p className="notice">พบยอดตรงกันในวันเดียวกัน ตรวจรายการเดิมก่อนเพิ่มยอดใหม่</p>
          {review.matches.map(m=><label className="checkline" key={m.id}>
            <input type="radio" name="existing" checked={'link:'+m.id===choice} disabled={!!m.slipHash||m.status!=='settled'||m.treatment!=='ordinary'||m.type!==(kind==='income'?'income':'expense')} onChange={()=>setChoice('link:'+m.id)}/>
            {m.title} · {m.slipHash?'มีสลิปแล้ว':m.status==='pending'?'รอดำเนินการ':m.treatment!=='ordinary'||m.type!==(kind==='income'?'income':'expense')?'ต่างประเภท':'เชื่อมโดยไม่เพิ่มยอด'}</label>)}
          <label className="checkline"><input type="radio" name="existing" checked={choice==='new'} onChange={()=>setChoice('new')}/>เป็นคนละรายการ ยืนยันเพิ่มยอดใหม่</label></>:<p className="success-text">ไม่พบเลขที่รายการซ้ำหรือยอดตรงกันในวันที่เลือก</p>}
      </div>:<>
        <p className="full small muted">{sourceName}{read.toBank&&' → '+read.toBank}{read.toDigits&&' ••• '+read.toDigits}</p>
        {readStatus&&<div className="full">{readStatus}</div>}
        <label className="field full slip-amount">ยอดเงิน (บาท)<input required inputMode="decimal" value={amount} placeholder="0.00" onChange={e=>setAmount(e.target.value)}/></label>
        {read.fee!=='0.00'&&<p className="notice full">ตรวจค่าธรรมเนียม {read.fee} ระบบไม่บวกเพิ่มให้</p>}
        <label className="field">วันที่<input type="date" required max={bangkokToday()} value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="field">เวลา<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
        {read.heading.includes('ชำระ')&&kind==='expense'&&predicted==='expense'&&<label className="checkline full"><input required type="checkbox"/>ตรวจแล้วว่าเป็นรายจ่ายใหม่ ไม่ใช่การชำระบิลเดิม</label>}
        <label className="field full">ประเภทรายการ<select value={kind} onChange={e=>{setKind(e.target.value as Kind);setCategory('');setSub('');setTrip('')}}>
          <option value="expense">รายจ่าย</option><option value="payment">ชำระบัตร / หนี้ / Pay Later</option><option value="self">โอนระหว่างบัญชีตัวเอง</option><option value="income">รายรับ</option></select></label>
        {kind==='self'?<p className="notice full">{predicted==='self'?'อาจเป็นการโอนให้ตัวเอง · ':''}ตรวจบัญชีปลายทางอีกครั้ง หากเป็นบัญชีของคุณให้ข้ามใบนี้ หากโอนให้ผู้อื่นให้เปลี่ยนประเภทรายการ</p>:<>
          {predicted!==kind&&predicted!=='expense'&&<label className="checkline full"><input required type="checkbox"/>ยืนยันว่าไม่ใช่{predicted==='payment'?'การชำระหนี้':'การโอนให้ตัวเอง'}</label>}
          {normal?<><EntryTitleField type={kind} history={history} loadHistory={loadHistory} historyLoading={historyLoading} historyMessage={historyMessage}
            value={title} placeholder={fallbackTitle} onChange={setTitle}/>
            <label className="field full">หมวดหมู่{!category&&suggestion?' · แนะนำจากประวัติ':''}<select value={cat} onChange={e=>{setCategory(e.target.value);setSub('')}}>
              <option value="">เลือกหมวดหมู่</option>{ws.categories.items.filter(c=>!c.archived&&c.type===kind).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            {!!children.length&&<label className="field full">หมวดย่อย<select value={subId} onChange={e=>{setCategory(cat);setSub(e.target.value)}}><option value="">ไม่ระบุ</option>{children.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
            {kind==='expense'&&ws.trips.items.some(t=>!t.archived)&&<label className="field full">ทริป<select value={trip} onChange={e=>setTrip(e.target.value)}><option value="">ไม่ผูกทริป</option>{ws.trips.items.filter(t=>!t.archived).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
          </>:<label className="field full">{read.payee} · เลือกบิลที่ต้องการชำระ<select value={bill} onChange={e=>setBill(e.target.value)}><option value="">{bills.length?'เลือกบิลเดิม':'ไม่พบบิลค้างชำระ'}</option>{bills.map(b=><option key={b.id} value={b.id}>{b.name} · {dateLabel(b.due)} · เหลือ {money(b.remaining)}</option>)}</select></label>}
          <label className="field full">บัญชีที่ใช้<select required value={bank} onChange={e=>setBank(e.target.value)}><option value="">เลือกบัญชีธนาคาร</option>{banks.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <details className="full small" open={!read.qr||read.qr!==read.printed}><summary>{read.qr?'อ่าน QR แล้ว':'อ่าน QR ไม่ได้ · ตรวจเลขที่รายการ'}</summary>
            <p>{read.heading} · {read.bank}</p><p>จาก {read.sender} ถึง {read.payee}</p>
            <label className="field">เลขที่รายการ<input required readOnly={!!read.qr} value={ref} onChange={e=>setRef(e.target.value.trim())}/></label>
            {(!read.qr||read.qr!==read.printed)&&<label className="checkline"><input type="checkbox" required/>ตรวจเลขที่รายการกับรูปแล้ว</label>}
          </details>
        </>}
      </>}
    </fieldset>
    {error&&<p className="error-text" role="alert">{error}</p>}
    <div className="slip-actions">
      {review&&<button type="button" className="button" disabled={busy} onClick={()=>{setReview(null);setError('')}}>แก้ไข</button>}
      {kind==='self'&&<button type="button" className="button primary" disabled={busy} onClick={skip}>โอนให้ตัวเอง · ข้ามโดยไม่เพิ่มยอด</button>}
      {kind!=='self'&&!review?.duplicate&&<button type="submit" className="button primary" disabled={busy||reading||!!review&&!choice}>
        {busy?<LoaderCircle className="animate-spin" size={17}/>:<Check size={17}/>}{review?existing?'เชื่อมรายการเดิม':'ยืนยัน'+label+' '+money(review.minor):'ตรวจรายการซ้ำ'}</button>}
    </div>
  </form>
}
