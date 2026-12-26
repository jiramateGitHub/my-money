import { describe, expect, it } from 'vitest'
import { seedWorkspace, validateChange, parseWorkspace, tripLabel } from './schema'

describe('workspace master/config integrity', () => {
  it('seeds only zero/default finance assumptions and no transaction history', () => {
    const data=seedWorkspace('2026-12')
    expect(data.finance.salaryMinor).toBe(0)
    expect(data.finance.livingMinor).toBe(0)
    expect(data.finance.openingCashMinor).toBeNull()
    expect(data.methods.items.every(m=>m.kind!=='credit')).toBe(true)
    expect(parseWorkspace(data)).toEqual(data)
  })
  it('keeps trip IDs, permits duplicate names and archives instead of deleting',()=>{
    const data=seedWorkspace('2026-12')
    const one={id:'one',name:'QA',startDate:'2026-01-01',archived:false}
    const two={...one,id:'two',startDate:'2026-02-01'}
    const next=validateChange(data,{key:'trips',value:{...data.trips,items:[one,two]}})
    expect(next.trips.items).toHaveLength(2)
    expect(()=>validateChange(next,{key:'trips',value:{...next.trips,items:[one]}})).toThrow()
    expect(()=>validateChange(data,{key:'trips',value:{...data.trips,items:[one,one]}})).toThrow()
    expect(validateChange(next,{key:'trips',value:{...next.trips,items:[{...one,archived:true},two]}}).trips.items[0].archived).toBe(true)
  })
  it('shows trip reference dates in the app Thai Gregorian format without changing the stored ID/date',()=>{
    const trip={id:'trip',name:'QA',startDate:'2026-01-01',archived:false}
    expect(tripLabel(trip)).toBe('QA · 1 ม.ค. 2026')
    expect(tripLabel({...trip,startDate:null})).toBe('QA')
    expect(tripLabel({...trip,archived:true})).toBe('QA · 1 ม.ค. 2026 (เก็บถาวร)')
    expect(trip.startDate).toBe('2026-01-01')
  })
  it('allows custom categories and children',()=>{
    const data=seedWorkspace('2026-12')
    const item={...data.categories.items[2],id:'custom',name:'ร้านกาแฟ',children:[{id:'drink',name:'เครื่องดื่ม',archived:false,sortOrder:0}]}
    expect(validateChange(data,{key:'categories',value:{...data.categories,items:[...data.categories.items,item]}}).categories.items.at(-1)).toEqual(item)
  })
  it('rejects duplicate names with normalization',()=>{
    const data=seedWorkspace('2026-12')
    const item={...data.categories.items[2],id:'duplicate',name:' อาหาร '}
    expect(()=>validateChange(data,{key:'categories',value:{...data.categories,items:[...data.categories.items,item]}})).toThrow()
  })
  it('preserves existing category IDs and types',()=>{
    const data=seedWorkspace('2026-12')
    expect(()=>validateChange(data,{key:'categories',value:{...data.categories,items:data.categories.items.filter(c=>c.id!=='food')}})).toThrow()
  })
  it('archives ordinary categories but protects required roles',()=>{
    const data=seedWorkspace('2026-12')
    const items=data.categories.items.map(c=>c.id==='food'?{...c,archived:true}:c)
    expect(validateChange(data,{key:'categories',value:{...data.categories,items}}).categories.items.find(c=>c.id==='food')?.archived).toBe(true)
    expect(()=>validateChange(data,{key:'categories',value:{...data.categories,items:items.map(c=>c.id==='salary'?{...c,archived:true}:c)}})).toThrow()
  })
  it('rejects archiving categories still assigned a budget',()=>{
    const data=seedWorkspace('2026-12')
    data.finance.livingMinor=10000;data.finance.categoryBudgets={food:5000}
    expect(()=>validateChange(data,{key:'categories',value:{...data.categories,items:data.categories.items.map(c=>c.id==='food'?{...c,archived:true}:c)}})).toThrow()
  })
  it('rejects budget greater than living total',()=>{
    const data=seedWorkspace('2026-12')
    expect(()=>validateChange(data,{key:'finance',value:{...data.finance,livingMinor:100,categoryBudgets:{food:101}}})).toThrow()
  })
  it('rejects invalid finance month and date',()=>{
    const data=seedWorkspace('2026-12')
    expect(()=>validateChange(data,{key:'finance',value:{...data.finance,effectiveMonth:'2026-11'}})).toThrow()
    expect(()=>validateChange(data,{key:'finance',value:{...data.finance,additions:[{id:'bonus',name:'โบนัส',date:'2027-02-30',amountMinor:100,categoryId:'extra'}]}})).toThrow()
  })
  it('allows credit card config but rejects invalid cycle',()=>{
    const data=seedWorkspace('2026-12')
    const item={...data.methods.items[0],id:'card',name:'บัตรตัวอย่าง',kind:'credit' as const,card:{limitMinor:null,cutDay:31,payDay:15}}
    expect(validateChange(data,{key:'methods',value:{...data.methods,items:[...data.methods.items,item]}}).methods.items.at(-1)?.card?.cutDay).toBe(31)
    expect(()=>validateChange(data,{key:'methods',value:{...data.methods,items:[...data.methods.items,{...item,card:{...item.card,cutDay:32}}]}})).toThrow()
    const paylater={...data.methods.items[0],id:'spay',name:'SPayLater',kind:'paylater' as const,paylater:{dueDay:15}}
    expect(validateChange(data,{key:'methods',value:{...data.methods,items:[...data.methods.items,paylater]}}).methods.items.at(-1)?.paylater?.dueDay).toBe(15)
  })
  it('rejects type changes and stale revisions',()=>{
    const data=seedWorkspace('2026-12')
    expect(()=>validateChange(data,{key:'methods',value:{...data.methods,items:data.methods.items.map(m=>m.id==='cash'?{...m,kind:'bank'}:m)}})).toThrow()
    expect(()=>validateChange(data,{key:'preferences',value:{...data.preferences,revision:2}})).toThrow()
  })
})
