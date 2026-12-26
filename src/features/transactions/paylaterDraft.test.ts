import { describe,it,expect } from 'vitest'
import { applyPaste,insertMissingMonths,splitClipboard } from './paylaterDraft'

describe('pay later clipboard',()=>{
  it('fills three consecutive months from a single starting row',()=>{
    const result=applyPaste(['2027-01'],0,'3850\n2600\n1480')
    expect(result.error).toBe('')
    expect(result.months).toEqual(['2027-01','2027-02','2027-03'])
    expect(result.amounts).toEqual({'2027-01':'3850','2027-02':'2600','2027-03':'1480'})
    expect(Object.values(result.amounts).reduce((a,v)=>a+Number(v),0)).toBe(7930)
  })
  it('preserves blank lines instead of shifting later amounts',()=>{
    const result=applyPaste(['2027-01'],0,'3850\n\n1480')
    expect(result.months).toEqual(['2027-01','2027-02','2027-03'])
    expect(result.amounts).toEqual({'2027-01':'3850','2027-03':'1480'})
  })
  it('accepts commas, baht labels, decimals, zero and windows newlines',()=>{
    const cells=splitClipboard('3,850.50\r\n0\r\n1,480 บาท')
    expect(cells.map(c=>c.value)).toEqual([385050,0,148000])
  })
  it('rejects invalid clipboard data without applying values',()=>{
    const result=applyPaste(['2027-01'],0,'3850\nabc\n1480')
    expect(result.error).toMatch(/ตัวเลข/)
    expect(result.amounts).toEqual({})
  })
  it('pastes from a middle row and across a year boundary',()=>{
    const result=applyPaste(['2026-11','2026-12'],1,'2600\n1480')
    expect(result.months).toEqual(['2026-11','2026-12','2027-01'])
    expect(result.amounts['2026-12']).toBe('2600')
    expect(result.amounts['2027-01']).toBe('1480')
  })
  it('inserts missing months without duplicating',()=>{
    expect(insertMissingMonths(['2027-01','2027-03'])).toEqual(['2027-01','2027-02','2027-03'])
  })
})
