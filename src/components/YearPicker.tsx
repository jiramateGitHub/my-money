export function YearPicker({value,onChange,max=9999}:{value:string;onChange:(year:string)=>void;max?:number}){
  return <form className="year-picker" onSubmit={event=>{
    event.preventDefault()
    const year=Number(new FormData(event.currentTarget).get('year'))
    onChange(String(year))
  }}>
    <label className="field">ปี ค.ศ.
      <input key={value} name="year" type="number" inputMode="numeric" min={1900} max={max} required defaultValue={value}/>
    </label>
    <button type="submit" className="button compact">แสดงปีที่เลือก</button>
  </form>
}
