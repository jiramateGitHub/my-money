import { expect, it } from 'vitest'
import { classify, kbankRef, referenceHash, slipDate, slipMoney } from './domain'

it('accepts a K PLUS reference only with matching lengths, bank and checksum',()=>{
  const payload='00390006000001010300402181111111111111111115102TH91043882'
  expect(kbankRef(payload)).toBe('1'.repeat(18))
  for(const modified of [payload.slice(1),payload.replace('3882','3883'),payload.replace('00402','00602'),'https://example.org'])expect(kbankRef(modified)).toBe('')
})
it('keeps satang and rejects ambiguous amounts',()=>{
  expect(slipMoney('1,234.50')).toBe('1234.50')
  expect(slipMoney('427.22')).toBe('427.22')
  for(const bad of ['4.2','1,2.30','42722','-1.20','50O.00','0.00 12.00'])expect(slipMoney(bad)).toBe('')
})
it('normalizes Buddhist dates and leaves ambiguous dates for review',()=>{
  expect(slipDate('26 ธ. ค. 69')).toBe('2026-12-26')
  expect(slipDate('1 ม.ค. 2569')).toBe('2026-01-01')
  expect(slipDate('31 ก.พ. 69')).toBe('')
  expect(slipDate('26 5.A. 69')).toBe('')
})
it('routes possible internal transfers and Pay Later separately',()=>{
  expect(classify('นาย ก','นายก')).toBe('self')
  expect(classify('','')).toBe('expense')
  expect(classify('','TikTok PaylLater')).toBe('payment')
})
it('does not discard leading zeroes or store the reference literally',async()=>{
  const a=await referenceHash('000012345678')
  expect(a).toMatch(/^[0-9a-f]{64}$/)
  expect(a).not.toEqual(await referenceHash('0012345678'))
})
