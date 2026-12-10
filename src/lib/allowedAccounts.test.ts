import { describe,expect,it } from 'vitest'
import { parseAllowedUids,isAllowedUid,canAccessWorkspace } from './allowedAccounts'

describe('configured account allowlist',()=>{
  it('allows both explicitly configured accounts, not arbitrary authenticated users',()=>{
    const allowed=parseAllowedUids('test-account, real-account','old-account')
    expect([...allowed]).toEqual(['test-account','real-account'])
    expect(isAllowedUid('test-account',allowed)).toBe(true)
    expect(isAllowedUid('real-account',allowed)).toBe(true)
    expect(isAllowedUid('old-account',allowed)).toBe(false)
    expect(isAllowedUid('stranger',allowed)).toBe(false)
  })
  it('retains legacy single-account config only when the new list is absent or blank',()=>{
    expect([...parseAllowedUids(undefined,'old-account')]).toEqual(['old-account'])
    expect([...parseAllowedUids('   ','old-account')]).toEqual(['old-account'])
  })
  it('trims entries and deduplicates, with exact case-sensitive membership',()=>{
    const allowed=parseAllowedUids(' A-1 , B_2,A-1 ','')
    expect([...allowed]).toEqual(['A-1','B_2'])
    expect(isAllowedUid('a-1',allowed)).toBe(false)
    expect(isAllowedUid('A',allowed)).toBe(false)
    expect(isAllowedUid(' A-1 ',allowed)).toBe(false)
  })
  it('fails closed for empty or malformed values rather than falling back',()=>{
    for(const list of ['a,,b','a,','a/b','a b','*','a,'.concat('x'.repeat(129))]){
      expect(parseAllowedUids(list,'old-account').size).toBe(0)
    }
    expect(parseAllowedUids(undefined,undefined).size).toBe(0)
    expect(parseAllowedUids('', 'a,b').size).toBe(0)
  })
  it('requires the authenticated UID to equal the requested workspace even for two allowed accounts',()=>{
    const allowed=parseAllowedUids('test-account,real-account','')
    for(const uid of allowed)expect(canAccessWorkspace(uid,uid,allowed)).toBe(true)
    expect(canAccessWorkspace('test-account','real-account',allowed)).toBe(false)
    expect(canAccessWorkspace('real-account','test-account',allowed)).toBe(false)
    expect(canAccessWorkspace('stranger','stranger',allowed)).toBe(false)
    expect(canAccessWorkspace('test-account',null,allowed)).toBe(false)
    expect(canAccessWorkspace('test-account',undefined,allowed)).toBe(false)
  })
})
