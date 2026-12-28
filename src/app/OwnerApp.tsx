import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './Shell'
import { useWorkspace } from '../features/settings/useWorkspace'
import { LoadingState,LoadFailure } from '../components/QueryState'
const DashboardPage = lazy(() => import('../features/overview/DashboardPage'))
const ReportsPage = lazy(() => import('../features/overview/ReportsPage'))
const PlanningPage = lazy(() => import('../features/planning/PlanningPage'))
const TransactionsPage = lazy(() => import('../features/transactions/TransactionsPage'))
const SettingsPage = lazy(() => import('../features/settings/SettingsPage').then(module => ({ default: module.SettingsPage })))

export default function OwnerApp({uid,accountEmail}:{uid:string;accountEmail:string}){
  const workspace=useWorkspace(uid)
  return <Shell accountEmail={accountEmail}>
    {workspace.isPending?<LoadingState title="กำลังเตรียมข้อมูล" detail="กำลังโหลดหมวดหมู่และการตั้งค่าบัญชี"/>:
      workspace.isError||!workspace.data?<LoadFailure title="โหลดข้อมูลไม่สำเร็จ" error={workspace.error} fetching={workspace.isFetching} retry={()=>void workspace.refetch()}/>:
      <Routes>
        <Route path="/settings" element={<Suspense fallback={<LoadingState title="กำลังโหลดการตั้งค่า…"/>}><SettingsPage accountEmail={accountEmail} uid={uid} data={workspace.data} refreshedAt={workspace.dataUpdatedAt} refresh={()=>void workspace.refetch()} refreshing={workspace.isFetching}/></Suspense>}/>
        <Route path="/transactions" element={<Suspense fallback={<LoadingState title="กำลังโหลดรายการ…"/>}><TransactionsPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/planning" element={<Suspense fallback={<LoadingState title="กำลังโหลดแผน…"/>}><PlanningPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/reports" element={<Suspense fallback={<LoadingState title="กำลังโหลดรายงาน…"/>}><ReportsPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="/" element={<Suspense fallback={<LoadingState title="กำลังโหลดภาพรวม…"/>}><DashboardPage uid={uid} workspace={workspace.data}/></Suspense>}/>
        <Route path="*" element={<Navigate to="/" replace/>}/>
      </Routes>}
  </Shell>
}
