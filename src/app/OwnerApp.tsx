import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, Link } from 'react-router-dom'
import { Shell } from './Shell'
import { useWorkspace } from '../features/settings/useWorkspace'
import { dataError } from '../lib/errors'
import { CircleAlert, LoaderCircle } from 'lucide-react'
const PlanningPage = lazy(() => import('../features/planning/PlanningPage'))
const TransactionsPage = lazy(() => import('../features/transactions/TransactionsPage'))
const SettingsPage = lazy(() => import('../features/settings/SettingsPage').then(module => ({ default: module.SettingsPage })))

export default function OwnerApp({uid}:{uid:string}){
  const workspace=useWorkspace(uid)
  return <Shell>
    {workspace.isPending?<section className="panel state-box" role="status"><LoaderCircle className="animate-spin"/><h2>กำลังเตรียมข้อมูล</h2><p>โหลด Master และการตั้งค่าจาก Firebase</p></section>:
      workspace.isError||!workspace.data?<section className="panel state-box" role="alert"><CircleAlert/><h2>โหลดข้อมูลไม่สำเร็จ</h2><p>{dataError(workspace.error)}</p><button className="button" disabled={workspace.isFetching} onClick={()=>void workspace.refetch()}>ลองอีกครั้ง</button></section>:
      <Routes>
        <Route path="/settings" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดการตั้งค่า…</section>}><SettingsPage uid={uid} data={workspace.data} refreshedAt={workspace.dataUpdatedAt} refresh={()=>void workspace.refetch()} refreshing={workspace.isFetching}/></Suspense>}/>
        <Route path="/transactions" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดรายการ…</section>}><TransactionsPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/planning" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดแผน…</section>}><PlanningPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/reports" element={<PendingPage title="รายงาน" description="กระแสเงินสดและค่าใช้จ่ายตามหมวด" phase="Phase 4"/>}/>
        <Route path="/" element={<PendingPage title="ภาพรวมการเงิน" description="ตั้งค่าข้อมูลพื้นฐานก่อนเริ่มบันทึกรายการ" phase="Phase 4" dashboard/>}/>
        <Route path="*" element={<Navigate to="/" replace/>}/>
      </Routes>}
  </Shell>
}
function PendingPage({title,description,phase,dashboard=false}:{title:string;description:string;phase:string;dashboard?:boolean}){
  return <><header className="page-heading"><div><h1>{title}</h1><p>{description}</p></div></header><section className="panel state-box"><span className="tag">{phase}</span><h2>{dashboard?'พร้อมเริ่มตั้งค่าการเงิน':'อยู่ในแผนพัฒนารอบถัดไป'}</h2><p>{dashboard?'กำหนดหมวดหมู่ วิธีชำระ รายได้และงบประมาณจากเมนูตั้งค่า ขณะนี้ยังไม่มีการแสดงยอดเงินสมมติ':'เมนูนี้จะพร้อมใช้งานในรอบพัฒนาถัดไป'}</p><Link className="button primary" to="/settings">ไปตั้งค่า</Link></section></>
}
