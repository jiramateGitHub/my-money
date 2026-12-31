import { useLayoutEffect,useRef,useState } from 'react'
import type { MouseEvent,ReactNode } from 'react'
import { Link,NavLink,useLocation } from 'react-router-dom'
import { Wallet,LayoutDashboard,List,CalendarDays,ChartColumn,Settings,LogOut,ChevronRight,Plus,UserRound } from 'lucide-react'
import { logout } from '../features/auth/useOwner'
const navigation=[{path:'/',label:'ภาพรวม',icon:LayoutDashboard},{path:'/transactions',label:'รายการรับจ่าย',icon:List},{path:'/planning',label:'แผนการเงิน',icon:CalendarDays},{path:'/reports',label:'รายงาน',icon:ChartColumn},{path:'/settings',label:'ตั้งค่า',icon:Settings}]
function jumpToContent(){
  window.scrollTo(0,0)
  document.getElementById('main-content')?.focus({preventScroll:true})
}
function repeatLink(event:MouseEvent<HTMLAnchorElement>){
  if(event.currentTarget.getAttribute('aria-current')!=='page'||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
  event.preventDefault()
  jumpToContent()
}
function MenuLabel({label,short}:{label:string;short?:string}){
  return short?<><span className="nav-full">{label}</span><span className="nav-short">{short}</span></>:<span>{label}</span>
}
function Brand(){return <NavLink className="brand" aria-label="My Money ภาพรวม" onClick={repeatLink} to="/"><span className="brand-icon"><Wallet size={22}/></span><span>My Money<small>Personal Finance</small></span></NavLink>}
export function Shell({children,accountEmail=''}:{children:ReactNode;accountEmail?:string}){
  const location=useLocation()
  const quickAdd=location.pathname==='/transactions'
    ?'/transactions?'+new URLSearchParams([...new URLSearchParams(location.search),['add','expense']])
    :'/transactions?add=expense'
  const current=navigation.find(item=>item.path===location.pathname)
  const label=current?.label??'ภาพรวม'
  const previousPath=useRef(location.pathname)
  const bottom=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const bar=bottom.current
    if(!bar)return
    const root=document.documentElement
    const measure=()=>root.style.setProperty('--bottom-height',bar.offsetHeight+'px')
    const observer=new ResizeObserver(measure)
    measure()
    observer.observe(bar,{box:'border-box'})
    return()=>{observer.disconnect();root.style.removeProperty('--bottom-height')}
  },[])
  useLayoutEffect(()=>{
    document.title=label+' | My Money'
    if(previousPath.current!==location.pathname){
      previousPath.current=location.pathname
      jumpToContent()
    }
    return()=>{document.title='My Money'}
  },[location.pathname,label])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function exit(){setBusy(true);setError('');try{await logout()}catch{setError('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่');setBusy(false)}}
  const links=navigation.map(({path,label,icon:Icon})=><NavLink key={path} aria-label={label} to={path} onClick={repeatLink} end={path==='/'} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={21}/><MenuLabel label={label} short={path==='/transactions'?'รับจ่าย':path==='/planning'?'แผน':undefined}/></NavLink>)
  return <div className="shell">
    <a href="#main-content" className="skip-link" onClick={e=>{e.preventDefault();jumpToContent()}}>ข้ามไปยังเนื้อหา {label}</a>
    <aside className="sidebar"><Brand/><nav aria-label="เมนูหลัก">{links}</nav><div className="sidebar-foot"><div className="sidebar-status"><UserRound size={17}/>บัญชีส่วนตัว</div><button className="button sidebar-logout" disabled={busy} onClick={()=>void exit()}><LogOut size={17}/>ออกจากระบบ</button></div></aside>
    <div className="workspace">
      <header className="topbar">
        <div className="crumb"><span>My Money</span><ChevronRight size={15}/><strong>{label}</strong></div>
        <div className="mobile-brand"><Brand/></div>
        <div className="top-actions">
          {accountEmail&&<>
            <button type="button" className="account-identity" popoverTarget="account-info" aria-label={'บัญชีที่ใช้งาน '+accountEmail}>
              <UserRound size={17}/><span>{accountEmail}</span>
            </button>
            <div id="account-info" popover="auto"><strong>บัญชีที่ใช้งาน</strong><p>{accountEmail}</p></div>
          </>}
          {location.pathname!=='/'&&location.pathname!=='/transactions'&&
            <Link className="button primary desktop-add" to={quickAdd} state={{quickAdd:true}}><Plus size={18}/>เพิ่มรายจ่าย</Link>}
          <NavLink className="icon-button mobile-reports" onClick={repeatLink} to="/reports" aria-label="รายงาน" title="รายงาน">
            <ChartColumn size={20}/><span>รายงาน</span>
          </NavLink>
          <button className="icon-button mobile-logout" aria-label="ออกจากระบบ" title="ออกจากระบบ" disabled={busy} onClick={()=>void exit()}><LogOut size={20}/></button>
        </div>
      </header>
      <main id="main-content" className="page-content" aria-label={label} tabIndex={-1}>
        {error&&<p role="alert" className="error-text">{error}</p>}{children}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="เมนูหลักสำหรับมือถือ" ref={bottom}>
      {links[0]}{links[1]}
      <Link className="nav-link mobile-add" aria-label="เพิ่มรายจ่าย" to={quickAdd} state={{quickAdd:true}}>
        <span className="add-circle" aria-hidden="true"><Plus size={23}/></span><MenuLabel label="เพิ่มรายจ่าย" short="รายจ่าย"/>
      </Link>
      {links[2]}{links[4]}
    </nav>
  </div>
}
