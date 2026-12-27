import { csvText,type Entry } from '../transactions/domain'
import type { Workspace } from '../settings/schema'

export const maxDataBytes=20*1024*1024
export const localTime=(iso:string)=>new Date(iso).toLocaleString('th-TH-u-ca-gregory',{
  timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
})

export function downloadFile(file:Blob,name:string){
  const url=URL.createObjectURL(file)
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export function downloadTransactionsCsv(entries:Entry[],workspace:Workspace,scope:string){
  const file=new Blob([csvText(entries,workspace)],{type:'text/csv;charset=utf-8'})
  if(file.size>maxDataBytes)return 'CSV เกิน 20 MB กรุณาเลือกช่วงวันที่สั้นลงแล้วส่งออกอีกครั้ง'
  downloadFile(file,'my-money-transactions-'+scope+'.csv')
  return ''
}
