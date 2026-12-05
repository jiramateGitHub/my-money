import { getFirestore } from 'firebase/firestore'
import { firebase, ownerUid } from './firebase'

// Firestore's web SDK uses memory cache by default. Do not enable persistent storage.
export function ownerDb(uid: string) {
  if (!firebase || uid !== ownerUid || firebase.auth.currentUser?.uid !== uid) {
    throw new Error('ต้องเข้าสู่ระบบด้วยบัญชีเจ้าของก่อน')
  }
  return getFirestore(firebase.app)
}
