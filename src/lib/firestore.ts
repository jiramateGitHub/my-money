import { getFirestore } from 'firebase/firestore'
import { firebase, canAccessUid } from './firebase'

// Firestore's web SDK uses memory cache by default. Do not enable persistent storage.
export function ownerDb(uid: string) {
  if (!firebase || !canAccessUid(uid, firebase.auth.currentUser?.uid)) {
    throw new Error('ต้องเข้าสู่ระบบด้วยบัญชีที่ได้รับอนุญาตและเข้าถึงข้อมูลของตนเองเท่านั้น')
  }
  return getFirestore(firebase.app)
}
