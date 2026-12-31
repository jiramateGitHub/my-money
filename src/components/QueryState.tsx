import { Hourglass, RefreshCw } from 'lucide-react'
import { dataError } from '../lib/errors'

export function RefreshButton({fetching,refresh,disabled=false,label='โหลดใหม่',variant='compact'}:{
  fetching:boolean;refresh:()=>void;disabled?:boolean;label?:string;variant?:'compact'|'full'|'icon'
}){
  const title=fetching?'กำลังโหลดข้อมูลใหม่…':label
  return <button type="button" className={variant==='icon'?'icon-button':variant==='full'?'button':'button compact'}
    title={title} aria-label={title} aria-busy={fetching} disabled={disabled||fetching} onClick={refresh}>
    {fetching?<Hourglass size={17}/>:<RefreshCw size={17}/>}
    {variant!=='icon'&&<span>{fetching?'กำลังโหลด…':label}</span>}
  </button>
}

export function LoadingState({title,detail}:{title:string;detail?:string}){
  return <section className="panel state-box" role="status">
    <h2>{title}</h2>
    {detail&&<p>{detail}</p>}
  </section>
}

type FailureProps={
  title:string
  error:unknown
  detail?:string
  retry:()=>void
  fetching:boolean
}

export function LoadFailure({title,error,detail,retry,fetching}:FailureProps){
  return <section className="panel state-box" role="alert">
    <h2>{title}</h2>
    <p>{detail??dataError(error)}</p>
    <button type="button" className="button" disabled={fetching} aria-busy={fetching} onClick={retry}>
      {fetching?'กำลังลองใหม่…':'ลองใหม่'}
    </button>
  </section>
}
