import { ZodError } from 'zod'
import { errorCode } from './networkErrors'
export { errorCode, isTransientNetworkError } from './networkErrors'
export function dataError(error: unknown): string {
  if (error instanceof ZodError) return error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง'
  switch (errorCode(error)) {
    case 'permission-denied': return 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงข้อมูล กรุณาตรวจสอบบัญชีที่เข้าสู่ระบบ'
    case 'resource-exhausted': return 'ถึงขีดจำกัด Firebase กรุณาหยุดทำรายการและตรวจโควต้า'
    case 'deadline-exceeded':
    case 'unavailable': return 'เชื่อมต่อไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
    case 'failed-precondition': return 'Firebase ยังไม่พร้อม กรุณาตรวจสอบการตั้งค่า'
    default: return error instanceof Error && !errorCode(error) ? error.message : 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่'
  }
}
