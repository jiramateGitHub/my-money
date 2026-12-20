import { shiftMonth } from '../lib/dates'

export function PeriodPresets({current,selected,custom,onMonth,onCustom}:{
  current:string
  selected:string
  custom:boolean
  onMonth:(month:string)=>void
  onCustom:()=>void
}){
  const prior=shiftMonth(current,-1)
  return <div className="period-presets" role="group" aria-label="ช่วงเวลา">
    <button type="button" className="button compact" aria-pressed={!custom && selected===current} onClick={()=>onMonth(current)}>เดือนนี้</button>
    <button type="button" className="button compact" aria-pressed={!custom && selected===prior} onClick={()=>onMonth(prior)}>เดือนก่อน</button>
    <button type="button" className="button compact" aria-pressed={custom} onClick={onCustom}>กำหนดช่วง</button>
  </div>
}
