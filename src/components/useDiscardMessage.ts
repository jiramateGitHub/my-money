import { useState } from 'react'

export function useDiscardMessage(...fields:unknown[]){
  const current=JSON.stringify(fields)
  const [initial]=useState(current)
  return current===initial?undefined:'ทิ้งการเปลี่ยนแปลงที่ยังไม่ได้บันทึกหรือไม่?'
}
