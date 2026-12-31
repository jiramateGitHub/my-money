import { useContext, useId, useState } from 'react'
import { parseMinor } from '../lib/money'
import { ShowFieldErrors } from './fieldValidation'

type Props={label:string;value:string;onChange:(value:string)=>void;primary?:boolean;initialFocus?:boolean;required?:boolean;allowZero?:boolean;readOnly?:boolean;maxMinor?:number}

export function AmountField({label,value,onChange,primary,initialFocus,required=true,allowZero,readOnly,maxMinor}:Props){
  const id=useId()
  const [touched,setTouched]=useState(!!value)
  const attempted=useContext(ShowFieldErrors)
  let error=''
  if(value){
    try{
      const amount=parseMinor(value)
      if(maxMinor!==undefined&&amount>maxMinor)error='ยอดชำระเกินยอดคงเหลือ'
      if(amount===0&&required&&!allowZero)error='กรอกยอดมากกว่าศูนย์'
    }catch(e){if(e instanceof Error)error=e.message}
  }
  const show=!!error&&(touched||attempted)
  return <div className={primary?'field amount-field full':'field'}>
    <label htmlFor={id}>{label}{required&&' *'}</label>
    <input id={id} data-initial-focus={initialFocus||undefined} inputMode="decimal" required={required} readOnly={readOnly}
      value={value} placeholder="0.00" data-field-error={!!error||undefined}
      aria-invalid={show} aria-describedby={show?id+'-error':undefined}
      onBlur={()=>setTouched(true)} onChange={e=>onChange(e.target.value)}/>
    {show&&<span className="amount-error" id={id+'-error'} role="alert">{error}</span>}
  </div>
}
