import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { money, parseMinor } from '../../lib/money'
import { dateLabel } from '../../lib/dates'
import { cashTotals, isoDate, sumMinor } from '../transactions/domain'
import type { Backup, DocumentRow, ExistingCsvMode, ImportRow } from './domain'

import { localTime } from './files'

function displayAmount(row:ImportRow){
  if(row.fields)return money(row.fields.amountMinor)
  try{return money(parseMinor(row.source.amount))}catch{return row.source.amount}
}

function Impact({income,expense}:{income:number;expense:number}){
  return <div className="data-impact" aria-live="polite">
    <div><span>เงินเข้า</span><strong className="income-text">{money(income)}</strong></div>
    <div><span>เงินออก</span><strong className="expense-text">{money(expense)}</strong></div>
    <div><span>เงินสดสุทธิ</span><strong>{money(income-expense)}</strong></div>
  </div>
}

export function ImportSummary({selected,total}:{selected:ImportRow[];total:number}){
  const settled=selected.flatMap(r=>r.fields?.status==='settled'?[r.fields]:[])
  const income=sumMinor(settled.filter(e=>e.type==='income').map(e=>e.amountMinor))
  const expense=sumMinor(settled.filter(e=>e.type==='expense').map(e=>e.amountMinor))
  return <div className="data-stack">
    <h3>เลือกนำเข้า {selected.length} จาก {total} แถว</h3>
    <Impact income={income} expense={expense}/>
    <p className="small muted">คิดเฉพาะรับแล้วและจ่ายแล้ว · รอดำเนินการ {selected.length-settled.length} รายการ</p>
  </div>
}

export function UpdateSummary({selected,total}:{selected:ImportRow[];total:number}){
  const before=sumMinor(selected.map(row=>row.previousAmountMinor??0))
  const after=sumMinor(selected.map(row=>row.fields?.amountMinor??0))
  return <div className="data-stack">
    <h3>เลือกอัปเดต {selected.length} จาก {total} แถว</h3>
    <div className="data-impact" aria-live="polite">
      <div><span>ยอดเดิมรวม</span><strong>{money(before)}</strong></div>
      <div><span>ยอดใหม่รวม</span><strong>{money(after)}</strong></div>
      <div><span>ส่วนต่าง</span><strong>{money(after-before)}</strong></div>
    </div>
  </div>
}

export function DeleteSummary({selected,total}:{selected:ImportRow[];total:number}){
  const settled=selected.flatMap(row=>row.fields?.status==='settled'?[row.fields]:[])
  const income=sumMinor(settled.filter(entry=>entry.type==='income').map(entry=>entry.amountMinor))
  const expense=sumMinor(settled.filter(entry=>entry.type==='expense').map(entry=>entry.amountMinor))
  return <div className="data-stack">
    <h3>เลือกลบ {selected.length} จาก {total} แถว</h3>
    <div className="data-impact" aria-live="polite">
      <div><span>รายรับที่จะลบ</span><strong>{money(income)}</strong></div>
      <div><span>รายจ่ายที่จะลบ</span><strong>{money(expense)}</strong></div>
      <div><span>ผลต่อเงินสดสุทธิ</span><strong>{money(expense-income)}</strong></div>
    </div>
    <p className="small muted">คิดเฉพาะรับแล้วและจ่ายแล้ว · รอดำเนินการ {selected.length-settled.length} รายการ</p>
  </div>
}

export function RestoreSummary({source,changes,compact}:{source:Backup;changes:DocumentRow[];compact:boolean}){
  const additions=new Set(changes.map(c=>c.path))
  const entries=source.transactions.filter(e=>additions.has('transactions/'+e.id))
  const totals=cashTotals(entries)
  const groups=[
    ['รายการรับจ่าย','transactions/'],['แผนการเงิน','plans/'],['ใบแจ้งยอดบัตร','statements/'],
    ['บิล Pay Later','paylaterBills/'],['ปรับกำหนดและยอด','adjustments/'],['ประวัติงบ','monthlyConfigs/'],['สถานการณ์จำลอง','scenarios/'],
  ]
  const counts=groups.map(([name,prefix])=>({name,count:changes.filter(c=>c.path.startsWith(prefix)).length}))
  counts.push({name:'ข้อมูลหลักและการตั้งค่า',count:changes.length-counts.reduce((a,c)=>a+c.count,0)})
  return <div className="data-stack">
    <h3>{changes.length?'จะกู้คืน '+changes.length+' เอกสาร':'ข้อมูลตรงกันแล้ว ไม่มีเอกสารที่ต้องกู้คืน'}</h3>
    <p className="small muted">สำรองเมื่อ {localTime(source.exportedAt)} · JSON รุ่น {source.schemaVersion}</p>
    {!!changes.length&&<>
      <Impact income={totals.cashIn} expense={totals.cashOut}/>
      <p className="small muted">เฉพาะเงินสดที่เพิ่มจากการกู้คืน รวมเงินกู้ที่ได้รับ ข้ามยอดรอดำเนินการและรายการที่ลบ</p>
      {!compact&&<dl className="data-counts">{counts.filter(c=>c.count).map(c=><div key={c.name}><dt>{c.name}</dt><dd>{c.count}</dd></div>)}</dl>}
    </>}
    <p className="small">ในไฟล์มี {source.transactions.length} รายการ · เพิ่ม {entries.length} รายการ (รวมประวัติที่ลบ {entries.filter(e=>e.deletedAt).length})</p>
  </div>
}

const pageSize=15
export function ImportReview({rows,excluded,toggle,mode='import'}:{rows:ImportRow[];excluded:Set<number>;toggle:(row:number)=>void;mode?:'import'|ExistingCsvMode}){
  const updating=mode==='update',deleting=mode==='delete'
  const action=deleting?'ลบ':updating?'อัปเดต':'นำเข้า'
  const [filter,setFilter]=useState('all')
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(0)
  const tools=useRef<HTMLDivElement>(null)
  function showPage(next:number){
    setPage(next)
    tools.current?.scrollIntoView({block:'start'})
    tools.current?.focus({preventScroll:true})
  }
  const selected=(r:ImportRow)=>!!r.fields&&!excluded.has(r.source.row)
  const selectedCount=rows.filter(selected).length
  const filters:[string,string,number][]=[
    ['all','ทั้งหมด',rows.length],['selected','เลือก',selectedCount],['skipped','ข้าม',rows.length-selectedCount],
  ]
  const needle=query.trim().toLowerCase()
  const filtered=rows.filter(r=>{
    if(filter!=='all'&&selected(r)!==(filter==='selected'))return false
    const s=r.source
    return !needle||[s.title,s.tripName,s.category,s.date,s.amount,s.row,r.issue,r.warning,mode!=='import'?r.id:''].join(' ').toLowerCase().includes(needle)
  })
  const pages=Math.ceil(filtered.length/pageSize)
  const index=Math.max(0,Math.min(page,pages-1))
  return <div className="data-stack">
    <div className="review-tools" ref={tools} tabIndex={-1}>
      <div role="group" aria-label="กรองผลตรวจ">{filters.map(([id,label,count])=>
        <button key={id} type="button" aria-pressed={filter===id} onClick={()=>{setFilter(id);setPage(0)}}>{label} {count}</button>)}</div>
      <label className="data-search"><Search size={16}/><input type="search" aria-label="ค้นหาในไฟล์" placeholder="ค้นหารายการหรือเหตุผล" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
    </div>
    <p className="small muted">{deleting?'ตรวจวันที่ ยอด และรหัส แล้วเลือกเฉพาะแถวที่ต้องการลบ':updating?'ตรวจยอดเดิมกับยอดใหม่ แล้วเลือกเฉพาะแถวที่ต้องการอัปเดต':'ยอดรวมทุกหน้าที่เลือก การค้นหาไม่เปลี่ยนยอด · ทริปใหม่จะสร้างพร้อมรายการที่เลือก'}</p>
    {!filtered.length&&<p role="status" className="data-empty">ไม่มีแถวที่ตรงกับตัวกรอง</p>}
    <div className="review-rows">
      {filtered.slice(index*pageSize,(index+1)*pageSize).map(r=>{
        const s=r.source
        const isSelected=selected(r)
        return <div key={s.row} className={'review-item'+(isSelected?'':' skipped')}>
          <div className="review-copy"><strong>{s.title||'ไม่มีชื่อรายการ'}</strong>
            <p>แถว {s.row} · {r.fields?dateLabel(r.fields.date):isoDate.safeParse(s.date).success?dateLabel(s.date):s.date} · {s.category}{s.tripName?' · '+s.tripName:''}</p>
            {deleting&&r.id&&<p>รหัส {r.id}</p>}
          </div>
          <div className="review-amount">
            {updating&&<p>เดิม {r.previousAmountMinor===undefined?'–':money(r.previousAmountMinor)}</p>}
            {updating&&<p>ใหม่</p>}
            <strong className={!isSelected?'':r.fields?.status==='pending'?'muted':r.fields?.type==='income'?'income-text':'expense-text'}>{deleting&&r.previousAmountMinor!==undefined?money(r.previousAmountMinor):displayAmount(r)}</strong>
            <p>{s.standard?.['ประเภท']??'รายจ่าย'} · {s.status}</p>
          </div>
          {r.fields?<label className="checkline"><input type="checkbox" aria-label={action+'แถว '+s.row} checked={isSelected} onChange={()=>toggle(s.row)}/>{isSelected?'เลือกแล้ว':'ไม่เลือก'}</label>:<span className="tag pending-tag">ข้าม</span>}
          {(r.issue||r.warning)&&<p className="review-reason">{r.issue||r.warning}</p>}
        </div>
      })}
    </div>
    {pages>1&&<div className="review-pages">
      <button className="icon-button" type="button" aria-label="หน้าก่อน" disabled={!index} onClick={()=>showPage(index-1)}><ChevronLeft size={18}/></button>
      <span role="status">หน้า {index+1} / {pages}</span>
      <button className="icon-button" type="button" aria-label="หน้าถัดไป" disabled={index+1===pages} onClick={()=>showPage(index+1)}><ChevronRight size={18}/></button>
    </div>}
  </div>
}
