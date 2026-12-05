// Development-only, anonymous aggregate diagnostics. No UID, record names, or financial payloads.
type Counter={requests:number;estimatedReads:number;writes:number;deletes:number}
const counts:Record<string,Counter>={}
export function measure(scope:string,requests:number,reads:number,writes=0,deletes=0){
  if(!import.meta.env.DEV)return
  const value=counts[scope]??{requests:0,estimatedReads:0,writes:0,deletes:0}
  value.requests+=requests;value.estimatedReads+=reads;value.writes+=writes;value.deletes+=deletes;counts[scope]=value
}
export function metricsSnapshot(){return Object.entries(counts).map(([scope,value])=>({scope,...value}))}
export function resetMetrics(){for(const key of Object.keys(counts))delete counts[key]}
