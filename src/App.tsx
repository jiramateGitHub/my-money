import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { LoginPage } from './features/auth/LoginPage'
import { useOwner } from './features/auth/useOwner'
import { LoaderCircle } from 'lucide-react'
const OwnerApp = lazy(() => import('./app/OwnerApp'))

export default function App(){
  const session=useOwner()
  if(!session.ready)return <main className="full-state" role="status"><LoaderCircle className="animate-spin"/>กำลังตรวจสอบการเข้าสู่ระบบ…</main>
  if(!session.user)return <Routes><Route path="/login" element={<LoginPage notice={session.notice}/>}/><Route path="*" element={<Navigate to="/login" replace/>}/></Routes>
  return <Routes><Route path="/login" element={<Navigate to="/" replace/>}/><Route path="*" element={<Suspense fallback={<main className="full-state" role="status"><LoaderCircle className="animate-spin"/>กำลังเปิด My Money…</main>}><OwnerApp uid={session.user.uid} accountEmail={session.user.email??''} key={session.user.uid}/></Suspense>}/></Routes>
}
