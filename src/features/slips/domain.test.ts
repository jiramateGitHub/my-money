import { expect, it } from 'vitest'
import { classify, miniQr, referenceHash, slipTimestamp, slipMoney } from './domain'

it('accepts a K PLUS reference only with matching lengths, bank and checksum',()=>{
  const payload='00390006000001010300402181111111111111111115102TH91043882'
  expect(miniQr(payload)).toEqual({code:'004',ref:'1'.repeat(18)})
  for(const modified of [payload.slice(1),payload.replace('3882','3883'),payload.replace('00402','00602'),'https://example.org'])expect(miniQr(modified)).toBeNull()
})
it('validates KTB mixed-case references and scopes reservations by source bank',async()=>{
  const payload='0038000600000101030060217A12abc123456789015102TH9104BD2C'
  const ref='A12abc12345678901'
  expect(miniQr(payload)).toEqual({code:'006',ref})
  expect(miniQr(payload.toUpperCase())).toBeNull()
  expect(await referenceHash(ref,'006')).toBe(await referenceHash(ref.toUpperCase(),'006'))
  expect(await referenceHash(ref,'006')).not.toBe(await referenceHash(ref,'004'))
})
it('flags masked names only with a substantial shared prefix and a known destination',()=>{
  expect(classify('นายทดสอบดี ก***','นาย ทดสอบดี กขค','กสิกรไทย')).toBe('self')
  expect(classify('นายทดสอบดี ก***','นาย คนอื่น','กสิกรไทย')).toBe('expense')
  expect(classify('นายก***','นายกขค','กรุงไทย')).toBe('expense')
  expect(classify('นายทดสอบดี ก***','นาย ทดสอบดี กขค')).toBe('expense')
})
it('keeps satang and rejects ambiguous amounts',()=>{
  expect(slipMoney('1,234.50')).toBe('1234.50')
  expect(slipMoney('427.22')).toBe('427.22')
  for(const bad of ['4.2','1,2.30','42722','-1.20','50O.00','0.00 12.00'])expect(slipMoney(bad)).toBe('')
})
it('normalizes Buddhist dates and leaves ambiguous dates for review',()=>{
  expect(slipTimestamp('26 ธ. ค. 69')).toEqual({date:'2026-12-26',time:''})
  expect(slipTimestamp('1 ม.ค. 2569')).toEqual({date:'2026-01-01',time:''})
  expect(slipTimestamp('วันที่ ๒๖ ธ ค ๖๙ - ๑๕:๓๐ น.')).toEqual({date:'2026-12-26',time:'15:30'})
  expect(slipTimestamp('26 ธันวาคม 2569 เวลา 15.30 น.')).toEqual({date:'2026-12-26',time:'15:30'})
  expect(slipTimestamp('26 Dec 2026 15:30')).toEqual({date:'2026-12-26',time:'15:30'})
  expect(slipTimestamp('10 ธ . ค , 69 15:30')).toEqual({date:'2026-12-10',time:'15:30'})
  expect(slipTimestamp('3 ม.ค. 70 07:45 น.')).toEqual({date:'2027-01-03',time:'07:45'})
  expect(slipTimestamp('3 ม.ค. 70 7:45 น.')).toEqual({date:'2027-01-03',time:''})
  for(const bad of ['31 ก.พ. 69','26 5.A. 69','26 Dec 69','03/04/69','26 ธ.ค. 69 25:30','26 ธ.ค. 69 27 ธ.ค. 69']){
    expect(slipTimestamp(bad)).toBeNull()
  }
})
it('routes possible internal transfers and Pay Later separately',()=>{
  expect(classify('นาย ก','นายก')).toBe('self')
  expect(classify('','')).toBe('expense')
  expect(classify('','TikTok PaylLater')).toBe('payment')
})
it('does not discard leading zeroes or store the reference literally',async()=>{
  const a=await referenceHash('000012345678','004')
  expect(a).toMatch(/^[0-9a-f]{64}$/)
  expect(a).not.toEqual(await referenceHash('0012345678','004'))
})
