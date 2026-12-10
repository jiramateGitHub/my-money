import { useEffect, useState } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import type { User } from 'firebase/auth'
import { firebase, isAllowedUid } from '../../lib/firebase'
import { queryClient } from '../../lib/queryClient'
import { resetMetrics } from '../../lib/queryMetrics'
type Session = {ready:boolean; user:User|null; notice:string}
export function useOwner(): Session {
  const [session,setSession] = useState<Session>({ready:!firebase,user:null,notice:''})
  useEffect(() => {
    if (!firebase) return
    const auth = firebase.auth
    let active = true
    let previousUid: string | null = null
    const unsubscribe = onAuthStateChanged(auth,user => {
      if (!active) return
      const nextUid = user && isAllowedUid(user.uid) ? user.uid : null
      if (previousUid !== nextUid || !nextUid) {
        void queryClient.cancelQueries()
        queryClient.clear()
        resetMetrics()
      }
      previousUid = nextUid
      if (user && !nextUid) {
        setSession({ready:true,user:null,notice:'บัญชีนี้ไม่ได้รับอนุญาตให้ใช้งาน'})
        void signOut(auth).catch(() => undefined)
        return
      }
      setSession(previous => ({ready:true,user,notice:user ? '' : previous.notice}))
    },() => { if(active) { void queryClient.cancelQueries();queryClient.clear();resetMetrics();previousUid=null;setSession({ready:true,user:null,notice:'ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ'}) } })
    return () => { active = false; unsubscribe() }
  },[])
  return session
}
export async function logout() {
  if (!firebase) return
  await queryClient.cancelQueries()
  await signOut(firebase.auth)
  queryClient.clear()
  resetMetrics()
  window.location.hash = '/login'
  window.location.reload()
}
