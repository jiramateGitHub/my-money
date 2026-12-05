import { describe, expect, it } from 'vitest'
import { bangkokToday } from './dates'
import { parseMinor, minorInput } from './money'
describe('money and Bangkok date helpers',()=>{
  it.each([['0',0],['1.01',101],['1230.50',123050],[' 2.5 ',250]])('parses %s as integer satang',(value,expected)=>expect(parseMinor(value)).toBe(expected))
  it.each(['-1','1.001','1e3','1,000','', '9007199254740992'])('rejects invalid money %s',value=>expect(()=>parseMinor(value)).toThrow())
  it('round trips amount',()=>expect(parseMinor(minorInput(123456))).toBe(123456))
  it('uses Thai calendar day across UTC boundary',()=>expect(bangkokToday(new Date('2026-12-09T18:00:00Z'))).toBe('2026-12-10'))
})
