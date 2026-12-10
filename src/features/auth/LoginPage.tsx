import { useState } from 'react'
import type { FormEvent } from 'react'
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { ArrowRight, Eye, EyeOff, LockKeyhole, Wallet, Info } from 'lucide-react'
import { firebase, missingConfig, isAllowedUid } from '../../lib/firebase'
export function LoginPage({notice=''}:{notice?:string}) {
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [success,setSuccess]=useState(false)
  async function submit(event:FormEvent) {
    event.preventDefault()
    if(!firebase||busy)return
    setBusy(true);setMessage('');setSuccess(false)
    try {
      const result=await signInWithEmailAndPassword(firebase.auth,email.trim(),password)
      if(!isAllowedUid(result.user.uid)){await signOut(firebase.auth);setMessage('บัญชีนี้ไม่ได้รับอนุญาต')}
    } catch {setMessage('เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบบัญชีและการเชื่อมต่อ')}
    finally {setPassword('');setBusy(false)}
  }
  async function reset(){
    if(!firebase||busy)return
    if(!email.trim()||!email.includes('@')){setSuccess(false);setMessage('กรอกอีเมลก่อนขอรีเซ็ตรหัสผ่าน');return}
    setBusy(true);setSuccess(false);setMessage('')
    try {await sendPasswordResetEmail(firebase.auth,email.trim());setSuccess(true);setMessage('หากมีบัญชีที่ตรงกับอีเมลนี้ ระบบจะส่งวิธีตั้งรหัสผ่านใหม่ให้')}
    catch {setMessage('ไม่สามารถส่งคำขอได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่')}
    finally {setBusy(false)}
  }
  return <main className="login"><div className="login-card">
    <section className="login-content">
      <div className="brand"><span className="brand-icon"><Wallet size={23}/></span><span>My Money<small>Personal Finance</small></span></div>
      <div className="login-intro"><span className="eyebrow">การเงินส่วนตัว</span><h1>จัดการเงินวันนี้<br/>วางแผนเดือนถัดไป</h1><p className="muted">บันทึกรับจ่าย วางแผนภาระ และเข้าใจเงินที่เหลือในทุกเดือน</p></div>
      {!firebase&&<div className="notice" role="status"><Info size={19}/><div><strong>{missingConfig.length?'ยังไม่ได้ตั้งค่า Firebase':'การตั้งค่า Firebase ไม่ถูกต้อง'}</strong><p>ตรวจสอบการตั้งค่า Firebase และรายการบัญชีที่ได้รับอนุญาต</p>{missingConfig.length>0&&<details><summary>ค่าที่ต้องตั้ง</summary><ul>{missingConfig.map(key=><li key={key}><code>{key}</code></li>)}</ul></details>}</div></div>}
      <form className="form-stack" onSubmit={submit}>
        <label className="field">อีเมล<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="name@example.com" disabled={!firebase||busy}/></label>
        <label className="field">รหัสผ่าน<span className="password-field"><input type={visible?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={!firebase||busy}/><button type="button" className="icon-button" aria-label={visible?'ซ่อนรหัสผ่าน':'แสดงรหัสผ่าน'} onClick={()=>setVisible(!visible)} disabled={!firebase||busy}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></label>
        {(message||notice)&&<p className={success?'success-text':'error-text'} role="status">{message||notice}</p>}
        <button className="button primary" disabled={!firebase||busy} type="submit">{busy?'กำลังดำเนินการ…':'เข้าสู่ระบบ'}<ArrowRight size={18}/></button>
        <button type="button" className="button ghost" disabled={!firebase||busy} onClick={()=>void reset()}>ลืมรหัสผ่าน</button>
      </form><p className="security-note"><LockKeyhole size={15}/>สำหรับบัญชีที่ได้รับอนุญาตเท่านั้น · ไม่มีการสมัครสมาชิก</p>
    </section>
    <aside className="login-art" aria-hidden="true"><div className="login-visual"><div className="mock-dashboard"><div className="mock-line"/><div className="mock-line short"/><div className="mock-chart"><svg viewBox="0 0 240 120"><path d="M0 20H240M0 50H240M0 80H240M0 110H240" stroke="#7469b3" fill="none"/><path d="M0 100L32 79L64 88L96 54L128 64L160 30L192 42L240 9V120H0Z" fill="#9b8aff44"/><path d="M0 100L32 79L64 88L96 54L128 64L160 30L192 42L240 9" stroke="#c9bdff" strokeWidth="4" fill="none" strokeLinecap="round"/></svg><div className="mock-donut"/></div><div className="mock-row"><span/><span/><span/></div></div><h2>เห็นภาพรวม<br/>วางแผนได้มั่นใจขึ้น</h2><p>รายรับ · รายจ่าย · ภาระในอนาคต</p></div></aside>
  </div></main>
}
