import { useState } from 'react'
import type { FormEvent } from 'react'
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Wallet, Info } from 'lucide-react'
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
      <div className="login-intro">
        <h1>เข้าสู่ระบบ</h1>
        <p className="muted">ใช้อีเมลและรหัสผ่านของบัญชี My Money</p>
      </div>
      {!firebase&&<div className="notice" role="status"><Info size={19}/><div><strong>{missingConfig.length?'ยังไม่ได้ตั้งค่า Firebase':'การตั้งค่า Firebase ไม่ถูกต้อง'}</strong><p>ตรวจสอบการตั้งค่า Firebase และรายการบัญชีที่ได้รับอนุญาต</p>{missingConfig.length>0&&<details><summary>ค่าที่ต้องตั้ง</summary><ul>{missingConfig.map(key=><li key={key}><code>{key}</code></li>)}</ul></details>}</div></div>}
      <form className="form-stack" onSubmit={submit}>
        <label className="field">อีเมล<span className="login-input"><Mail size={19}/><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="name@example.com" disabled={!firebase||busy}/></span></label>
        <div className="field"><div className="password-label"><label htmlFor="password">รหัสผ่าน</label><button type="button" disabled={!firebase||busy} onClick={()=>void reset()}>ลืมรหัสผ่าน?</button></div><span className="login-input password-field"><LockKeyhole size={19}/><input id="password" placeholder="กรอกรหัสผ่าน" type={visible?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={!firebase||busy}/><button type="button" className="icon-button" aria-label={visible?'ซ่อนรหัสผ่าน':'แสดงรหัสผ่าน'} onClick={()=>setVisible(!visible)} disabled={!firebase||busy}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></div>
        {(message||notice)&&<p className={success?'success-text':'error-text'} role={success?'status':'alert'}>{message||notice}</p>}
        <button className="button primary" disabled={!firebase||busy} aria-busy={busy} type="submit">{busy?'กำลังดำเนินการ…':'เข้าสู่ระบบ'}<ArrowRight size={18}/></button>
      </form><p className="security-note"><ShieldCheck size={17}/>สำหรับบัญชีที่ได้รับอนุญาตเท่านั้น</p>
    </section>
    <aside className="login-art" aria-hidden="true"><div className="login-visual"><h2>เห็นภาพรวม<br/>วางแผนได้มั่นใจขึ้น</h2><p>รายรับ · รายจ่าย · ภาระในอนาคต</p></div></aside>
  </div></main>
}
