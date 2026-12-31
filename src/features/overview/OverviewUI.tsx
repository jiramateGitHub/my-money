import { useState } from 'react'
import { ArrowDownLeft,ArrowUpRight,Wallet,RefreshCw } from 'lucide-react'
import { money } from '../../lib/money'
import { LoadingState,LoadFailure } from '../../components/QueryState'
import { metricsSnapshot,resetMetrics } from '../../lib/queryMetrics'

export function CashSummary({earned,out,net,ledger=false,label='เงินสดสุทธิ',detail='รวมเงินกู้ที่ได้รับ หากมี'}:{
  earned:number;out:number;net:number;ledger?:boolean;label?:string;detail?:string
}){
  return <div className={ledger?'ledger-summary transaction-summary':'ledger-summary'}>
    <section className="panel cash-card income">
      <div className="cash-label"><ArrowDownLeft size={19}/>รายรับจริง</div>
      <strong>{money(earned)}</strong>
      <p className="small muted">ไม่รวมเงินกู้</p>
    </section>
    <section className="panel cash-card expense">
      <div className="cash-label"><ArrowUpRight size={19}/>เงินออกจริง</div>
      <strong>{money(out)}</strong>
      <p className="small muted">ไม่รวมยอดซื้อผ่านบัตร</p>
    </section>
    <section className="panel cash-card remaining">
      <div className="cash-label"><Wallet size={19}/>{label}</div>
      <strong>{money(net)}</strong>
      <p className="small muted">{detail}</p>
    </section>
  </div>
}
export function LoadState({error,loaded,total,refresh,fetching}:{error:unknown;loaded:number;total:number;refresh:()=>void;fetching:boolean}){
 return error?<LoadFailure title="โหลดข้อมูลการเงินไม่สำเร็จ" error={error} fetching={fetching} retry={refresh}/>
  :<LoadingState title="กำลังเตรียมข้อมูลการเงิน" detail={loaded===total?'กำลังเตรียมข้อมูลแผนและยอดคงเหลือ':'โหลดรายการแล้ว '+loaded+'/'+total+' เดือน'}/>
}
export function RefreshAction({updatedAt,fetching,refresh}:{updatedAt:number;fetching:boolean;refresh:()=>void}){
 return <div className="overview-refresh">{updatedAt>0&&<span className="small muted">ข้อมูล ณ {new Date(updatedAt).toLocaleTimeString('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'})}</span>}<button type="button" className="button compact" aria-label="โหลดใหม่" title="โหลดใหม่" disabled={fetching} onClick={refresh}><RefreshCw size={16} className={fetching?'animate-spin':''}/><span>โหลดใหม่</span></button></div>
}
export function MetricsPanel(){
 const [rows,setRows]=useState(metricsSnapshot)
 return <details className="panel"><summary className="plan-summary-trigger">Dev: Firebase usage estimate</summary><p className="small muted">เฉพาะคำขอที่ SDK ตอบกลับและ transaction attempts ใน session นี้ ไม่ใช่ billing จริง (ไม่รวม index reads, retry ภายใน SDK, Auth)</p><div className="heading-actions"><button className="button compact" onClick={()=>setRows(metricsSnapshot())}>อ่านตัวนับ</button><button className="button compact" onClick={()=>{resetMetrics();setRows([])}}>รีเซ็ตตัวนับ</button></div><div className="schedule-scroll"><table><thead><tr><th>Scope</th><th>Read calls</th><th>Est. reads</th><th>Writes</th><th>Deletes</th></tr></thead><tbody>{rows.map(r=><tr key={r.scope}><td>{r.scope}</td><td>{r.requests}</td><td>{r.estimatedReads}</td><td>{r.writes}</td><td>{r.deletes}</td></tr>)}</tbody></table></div></details>
}
