import { test,expect } from '@playwright/test'
import type { Page } from '@playwright/test'

const url='/e2e/harness.html?view=shell#/'
const mobile=(page:Page)=>page.locator('.bottom-nav')

async function traverse(page:Page,direction:'back'|'forward',discard:boolean){
  const prompt=page.waitForEvent('dialog')
  await page.evaluate(direction=>{setTimeout(()=>history[direction](),0)},direction)
  const dialog=await prompt
  expect(dialog.type()).toBe('confirm')
  if(discard)await dialog.accept()
  else await dialog.dismiss()
}

test('Back protects quick add without duplicating entries, then restores the destination focus',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto(url)
  await mobile(page).getByLabel('ตั้งค่า').click()
  await page.getByRole('heading',{name:'ตั้งค่า',exact:true}).waitFor()
  await mobile(page).getByLabel('เพิ่มรายจ่าย').click()
  const amount=page.getByLabel('จำนวนเงิน (บาท)')
  await amount.fill('253')
  const original=page.url()
  const length=await page.evaluate(()=>history.length)
  await traverse(page,'back',false)
  await expect(page).toHaveURL(original)
  await expect(amount).toHaveValue('253')
  expect(await page.evaluate(()=>history.length)).toBe(length)
  await traverse(page,'back',true)
  await expect(page).toHaveURL(/#\/settings$/)
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goForward()
  await expect(amount).toHaveValue('')
  await expect(amount).toBeFocused()
})

test('Forward protects a local budget dialog and keeps the edited value on cancel',async({page})=>{
  await page.goto(url+'settings')
  await page.locator('.sidebar nav').getByLabel('แผนการเงิน').click()
  await expect(page).toHaveTitle('แผนการเงิน | My Money')
  await page.goBack()
  await page.getByRole('button',{name:'แก้ไขประมาณการ'}).click()
  await page.getByLabel('เงินเดือน (บาท)').fill('34000')
  await traverse(page,'forward',false)
  await expect(page).toHaveURL(/#\/settings$/)
  await expect(page.getByLabel('เงินเดือน (บาท)')).toHaveValue('34000')
  await traverse(page,'forward',true)
  await expect(page.getByRole('main',{name:'แผนการเงิน'})).toBeFocused()
})

test('skip link, page titles, repeat link and keyboard navigation work across breakpoints',async({page})=>{
  await page.goto(url)
  await page.getByRole('main').waitFor()
  await page.keyboard.press('Tab')
  await expect(page.locator('.skip-link')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  for(const width of [901,900,390]){
    await page.setViewportSize({width,height:700})
    const menu=page.getByRole('navigation',{name:/เมนูหลัก/})
    await menu.getByLabel('แผนการเงิน').click()
    await expect(page.getByRole('main')).toBeFocused()
    await expect(page).toHaveTitle('แผนการเงิน | My Money')
    await page.getByRole('link',{name:'ไปที่รอชำระ'}).waitFor()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link',{name:'ไปที่รอชำระ'})).toBeFocused()
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight))
    await menu.getByLabel('แผนการเงิน').click()
    expect(await page.evaluate(()=>scrollY)).toBe(0)
    await menu.getByLabel('ตั้งค่า').click()
    await expect(page.getByRole('main',{name:'ตั้งค่า'})).toBeFocused()
  }
})

test('large text leaves room for the last action, account details and forced colors',async({page})=>{
  await page.goto(url+'settings')
  await page.locator('.settings-return').waitFor({state:'attached'})
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%'})
  for(const width of [320,390,768,900]){
    await page.setViewportSize({width,height:700})
    await expect.poll(()=>page.evaluate(()=>{
      window.scrollTo(0,document.body.scrollHeight)
      const box=(selector:string)=>document.querySelector(selector)!.getBoundingClientRect()
      return box('.settings-return').bottom<=box('.bottom-nav').top&&box('.account-identity').width>=44&&document.documentElement.scrollWidth<=innerWidth
    })).toBe(true)
  }
  await page.setViewportSize({width:320,height:568})
  await page.locator('.account-identity').click()
  await expect(page.locator('#account-info')).toBeVisible()
  await expect(page.locator('#account-info')).toContainText('demonstration.user@account.example.invalid')
  await page.keyboard.press('Escape')
  await expect(page.locator('.account-identity')).toBeFocused()
  await page.emulateMedia({forcedColors:'active'})
  await expect(mobile(page).locator('[aria-current=page]')).toHaveCSS('text-decoration-line','underline')
})

test('settings shortcuts fit large Thai text and move keyboard focus clear of navigation',async({page})=>{
  await page.setViewportSize({width:320,height:568})
  await page.goto(url+'settings')
  const shortcuts=page.getByRole('navigation',{name:'ไปยังส่วนตั้งค่า'})
  await shortcuts.waitFor()
  await page.evaluate(async()=>{
    document.documentElement.style.fontSize='200%'
    await document.fonts.ready
  })
  const buttons=shortcuts.getByRole('button')
  await expect(buttons).toHaveCount(6)
  expect(await buttons.evaluateAll(items=>items.every(b=>b.scrollWidth<=b.clientWidth&&b.clientHeight>=44))).toBe(true)
  await shortcuts.getByRole('button',{name:'งบประมาณ'}).press('Enter')
  const heading=page.locator('#budget')
  await expect(heading).toBeFocused()
  await expect.poll(()=>heading.evaluate(h=>{
    const rect=h.getBoundingClientRect()
    return rect.top>document.querySelector('.topbar')!.getBoundingClientRect().bottom&&
      rect.bottom<document.querySelector('.bottom-nav')!.getBoundingClientRect().top
  })).toBe(true)
  await page.locator('.settings-return').press('Enter')
  await expect(page.locator('#settings-top')).toBeFocused()
})

test('forecast links identify entries and amounts reflow on narrow screens',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-31T05:00:00Z'))
  await page.setViewportSize({width:320,height:568})
  await page.goto('/e2e/harness.html?view=shell&restored2026#/planning')
  const month=page.locator('.fc-month').first()
  await month.locator('summary').first().press('Enter')
  await month.locator('summary').filter({hasText:'รับแล้ว'}).press('Enter')
  const link=month.getByRole('link',{name:'จัดการรายการ เงินเดือนทดสอบ'})
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  expect(await link.evaluate(a=>a.offsetHeight>=44&&a.offsetWidth>=44)).toBe(true)
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%'})
  const amount=month.locator('.fc-line').filter({has:page.getByRole('link',{name:'จัดการรายการ เงินเดือนทดสอบ'})}).locator('strong')
  await expect(amount).toHaveText('฿38,482.57')
  expect(await amount.evaluate(el=>el.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
  await link.press('Enter')
  await expect(page).toHaveURL(/transactions\?entry=test-salary-11/)
})

test('short landscape shows the selected entry type and the focused amount',async({page})=>{
  await page.setViewportSize({width:568,height:320})
  await page.goto(url)
  await mobile(page).getByLabel('เพิ่มรายจ่าย').click()
  await expect(page.getByLabel('จำนวนเงิน (บาท)')).toBeFocused()
  await expect(page.locator('dialog .entry-type button').last()).toBeInViewport({ratio:1})
  await expect(page.getByLabel('จำนวนเงิน (บาท)')).toBeInViewport({ratio:1})
})

test('Escape protects split amounts and restores the row action',async({page})=>{
  await page.goto('/e2e/harness.html?view=shell&state=cash-review#/transactions')
  await page.locator('.ledger-manage').first().click()
  const split=page.getByRole('button',{name:'แยกรายการ'})
  await split.click()
  const amount=page.getByLabel('จำนวนเงินส่วนที่ 1')
  await amount.fill('4.995')
  await amount.blur()
  await expect(amount).toHaveAttribute('aria-invalid','true')
  await amount.fill('65')
  await expect(page.locator('dialog [role=status]')).toContainText('85.00')
  page.once('dialog',d=>d.dismiss())
  await page.keyboard.press('Escape')
  await expect(amount).toHaveValue('65')
  page.once('dialog',d=>d.accept())
  await page.keyboard.press('Escape')
  await expect(split).toBeFocused()
})

test('dashboard shortcuts focus the requested finance field',async({page})=>{
  await page.goto(url)
  await page.getByText('ตั้งงบ',{exact:true}).click()
  await expect(page.getByLabel('งบใช้จ่ายทั่วไป (บาท)')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(url+'settings')
  await page.goBack()
  await page.getByRole('link',{name:'ตั้งยอดต้นเดือน'}).click()
  await expect(page.getByLabel('เงินสดต้นเดือน (บาท)')).toBeFocused()
})

test('ledger selection survives reload and quick add cancellation',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto(url+'transactions?tab=due&month=2027-04')
  await page.locator('#ledger-tab-due').press('ArrowRight')
  await expect(page).toHaveURL(/tab=debt/)
  await page.reload()
  await expect(page.locator('#ledger-tab-debt')).toHaveAttribute('aria-selected','true')
  await page.locator('#ledger-tab-due').click()
  await expect(page).toHaveURL(/month=2027-04/)
  await mobile(page).getByLabel('ตั้งค่า').click()
  await mobile(page).getByLabel('เพิ่มรายจ่าย').click()
  await page.getByLabel('จำนวนเงิน (บาท)').fill('65')
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'ยกเลิก'}).click()
  await expect(page).toHaveURL(url+'settings')
})

test('large text fits report controls and keeps the active amount visible after rotation',async({page})=>{
  await page.setViewportSize({width:320,height:568})
  await page.goto(url+'reports')
  await page.locator('.report-period-panel').waitFor()
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%'})
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  await expect.poll(()=>page.locator('.report-period-panel .overview-refresh').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true)
  await mobile(page).getByLabel('เพิ่มรายจ่าย').click()
  const amount=page.getByLabel('จำนวนเงิน (บาท)')
  await expect(amount).toBeFocused()
  await page.setViewportSize({width:568,height:320})
  await expect(amount).toBeInViewport({ratio:1})
})
