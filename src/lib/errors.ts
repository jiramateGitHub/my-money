import { ZodError } from 'zod'
import { errorCode } from './networkErrors'
export { errorCode, isTransientNetworkError } from './networkErrors'
export function dataError(error: unknown): string {
  if (error instanceof ZodError) return error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง'
  switch (errorCode(error)) {
    case 'permission-denied': return 'ไม่มีสิทธิ์เข้าถึงข้อมูล กรุณาตรวจ Owner UID และ Firestore Rules'
    case 'resource-exhausted': return 'ถึงขีดจำกัด Firebase กรุณาหยุดทำรายการและตรวจโควต้า'
    case 'unavailable': return 'เชื่อมต่อ Firebase ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่'
    case 'failed-precondition': return 'Firebase ยังไม่พร้อม กรุณาตรวจสอบการตั้งค่า'
    default: return error instanceof Error && !errorCode(error) ? error.message : 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่'
  }
}
