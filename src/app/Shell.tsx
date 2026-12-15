import { useLayoutEffect,useState } from 'react'
import type { ReactNode } from 'react'
import { Link,NavLink,useLocation } from 'react-router-dom'
import { Wallet,LayoutDashboard,List,CalendarDays,ChartColumn,Settings,LogOut,ChevronRight,Plus } from 'lucide-react'
import { logout } from '../features/auth/useOwner'
const navigation=[{path:'/',label:'ภาพรวม',icon:LayoutDashboard},{path:'/transactions',label:'รายการรับจ่าย',icon:List},{path:'/planning',label:'แผนการเงิน',icon:CalendarDays},{path:'/reports',label:'รายงาน',icon:ChartColumn},{path:'/settings',label:'ตั้งค่า',icon:Settings}]
function Brand(){return <NavLink className="brand" to="/"><span className="brand-icon"><Wallet size={22}/></span><span>My Money<small>Personal Finance</small></span></NavLink>}
export function Shell({children,accountEmail=''}:{children:ReactNode;accountEmail?:string}){
  const location=useLocation()
  // A new route starts at its heading; query-only changes (e.g. add dialog) keep position.
  useLayoutEffect(()=>{window.scrollTo(0,0)},[location.pathname])
  const current=navigation.find(item=>item.path===location.pathname)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function exit(){setBusy(true);setError('');try{await logout()}catch{setError('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่');setBusy(false)}}
  const links=navigation.map(({path,label,icon:Icon})=><NavLink key={path} to={path} end={path==='/'} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={21}/><span>{label}</span></NavLink>)
  return <div className="shell"><a href="#main-content" className="skip-link" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>ข้ามไปยังเนื้อหา {current?.label ?? 'ภาพรวม'}</a>
    <aside className="sidebar"><Brand/><nav aria-label="เมนูหลัก">{links}</nav><div className="sidebar-foot"><div className="sidebar-status"><span className="connection-dot"/>บัญชีส่วนตัว</div><button className="button sidebar-logout" disabled={busy} onClick={()=>void exit()}><LogOut size={17}/>ออกจากระบบ</button></div></aside>
    <div className="workspace"><header className="topbar"><div className="crumb"><span>My Money</span><ChevronRight size={15}/><strong>{current?.label??'ภาพรวม'}</strong></div><div className="mobile-brand"><Brand/></div><div className="top-actions">{accountEmail&&<span className="account-identity" title={accountEmail} aria-label={`บัญชีที่ใช้งาน ${accountEmail}`}>{accountEmail}</span>}{location.pathname !== '/' && location.pathname !== '/transactions' && <Link className="button primary desktop-add" to="/transactions?add=expense"><Plus size={18}/>เพิ่มรายการ</Link>}<button className="icon-button mobile-logout" aria-label="ออกจากระบบ" title="ออกจากระบบ" disabled={busy} onClick={()=>void exit()}><LogOut size={20}/></button></div></header>
    <main id="main-content" className="page-content" aria-label={current?.label ?? 'ภาพรวม'} tabIndex={-1}>{error&&<p role="alert" className="error-text">{error}</p>}{location.pathname === '/settings' && accountEmail && <p className="workspace-email">บัญชีที่ใช้งาน <strong>{accountEmail}</strong></p>}{children}</main></div>
    <nav className="bottom-nav" aria-label="เมนูหลักสำหรับมือถือ">{links[0]}{links[1]}<Link className="nav-link mobile-add" aria-label="เพิ่มรายการรายจ่าย" to="/transactions?add=expense"><span className="add-circle" aria-hidden="true"><Plus size={23}/></span><span>เพิ่มรายการ</span></Link>{links[2]}{links[4]}</nav></div>
}
