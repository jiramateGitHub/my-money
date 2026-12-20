import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './Shell'
import { useWorkspace } from '../features/settings/useWorkspace'
import { dataError } from '../lib/errors'
import { CircleAlert, LoaderCircle } from 'lucide-react'
const DashboardPage = lazy(() => import('../features/overview/DashboardPage'))
const ReportsPage = lazy(() => import('../features/overview/ReportsPage'))
const PlanningPage = lazy(() => import('../features/planning/PlanningPage'))
const TransactionsPage = lazy(() => import('../features/transactions/TransactionsPage'))
const SettingsPage = lazy(() => import('../features/settings/SettingsPage').then(module => ({ default: module.SettingsPage })))

export default function OwnerApp({uid,accountEmail}:{uid:string;accountEmail:string}){
  const workspace=useWorkspace(uid)
  return <Shell accountEmail={accountEmail}>
    {workspace.isPending?<section className="panel state-box" role="status"><LoaderCircle className="animate-spin"/><h2>กำลังเตรียมข้อมูล</h2><p>กำลังโหลดหมวดหมู่และการตั้งค่าบัญชี</p></section>:
      workspace.isError||!workspace.data?<section className="panel state-box" role="alert"><CircleAlert/><h2>โหลดข้อมูลไม่สำเร็จ</h2><p>{dataError(workspace.error)}</p><button className="button" disabled={workspace.isFetching} onClick={()=>void workspace.refetch()}>ลองอีกครั้ง</button></section>:
      <Routes>
        <Route path="/settings" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดการตั้งค่า…</section>}><SettingsPage accountEmail={accountEmail} uid={uid} data={workspace.data} refreshedAt={workspace.dataUpdatedAt} refresh={()=>void workspace.refetch()} refreshing={workspace.isFetching}/></Suspense>}/>
        <Route path="/transactions" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดรายการ…</section>}><TransactionsPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/planning" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดแผน…</section>}><PlanningPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/reports" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดรายงาน…</section>}><ReportsPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/" element={<Suspense fallback={<section className="panel state-box">กำลังโหลดภาพรวม…</section>}><DashboardPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="*" element={<Navigate to="/" replace/>}/>
      </Routes>}
  </Shell>
}
