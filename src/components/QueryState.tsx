import { dataError } from '../lib/errors'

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
    <button type="button" className="button" disabled={fetching} onClick={retry}>
      {fetching?'กำลังลองใหม่…':'ลองใหม่'}
    </button>
  </section>
}
