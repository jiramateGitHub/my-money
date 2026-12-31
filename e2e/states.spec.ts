import { expect,test } from '@playwright/test'

test.use({viewport:{width:360,height:740}})

test('refresh remains identifiable without motion and prevents another request',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:320,height:568})
  await page.goto('/e2e/harness.html?view=settings&state=refreshing')
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%'})
  const refresh=page.getByRole('button',{name:'กำลังโหลดข้อมูลใหม่…'})
  await expect(refresh).toBeDisabled()
  await expect(refresh).toHaveAttribute('aria-busy','true')
  await expect(refresh).toContainText('กำลังโหลด…')
  await expect(refresh).toBeInViewport({ratio:1})
  await expect(page.getByRole('button',{name:'แก้ไขประมาณการ'})).toBeDisabled()
  await page.goto('/e2e/harness.html?view=settings')
  await expect(page.getByRole('button',{name:'โหลดใหม่',exact:true})).toBeEnabled()
})

test('monthly ledger is only observed when a tab or editor needs it',async({page})=>{
  await page.goto('/e2e/harness.html?view=transactions&state=observe-ledger')
  const count=()=>page.locator('body').getAttribute('data-ledger-observers')
  await expect(page.getByRole('tab',{name:'หนี้และผ่อน'})).toBeVisible()
  expect(await count()).toBeNull()
  await page.getByRole('tab',{name:'รอชำระ'}).click()
  expect(await count()).toBeNull()
  await page.getByRole('tab',{name:'รายการทั้งหมด'}).click()
  await expect.poll(count).toBe('1')
  await page.getByRole('tab',{name:'หนี้และผ่อน'}).click()
  await expect.poll(count).toBe('0')
  await page.getByRole('button',{name:'รายจ่าย',exact:true}).click()
  await expect.poll(count).toBe('1')
})

test('debt and due tabs distinguish loading, invalid calculations and an empty month',async({page})=>{
  const open=(state:string)=>page.goto('/e2e/harness.html?view=transactions&state='+state)
  await open('loading')
  await expect(page.getByRole('status')).toContainText('กำลังโหลดหนี้และผ่อน')
  await open('invalid')
  await expect(page.getByRole('alert')).toContainText('คำนวณยอดตามแผนไม่สำเร็จ')
  await page.getByRole('tab',{name:'รอชำระ'}).click()
  await expect(page.getByRole('alert')).toContainText('ใบแจ้งยอดอ้างถึงงวด')
  await expect(page.getByText('ไม่มีรายการรอชำระในเดือนนี้')).toHaveCount(0)
  await open('empty')
  await page.getByRole('tab',{name:'รอชำระ'}).click()
  await expect(page.getByText('ไม่มีรายการรอชำระในเดือนนี้')).toBeVisible()
})

test('failed reads explain recovery without showing stale totals as current',async({page})=>{
  for(const [view,state] of [['dashboard','offline'],['reports','offline'],['transactions','offline'],['planning','month-error'],['planning','scenario-error']]){
    await page.goto('/e2e/harness.html?view='+view+'&state='+state)
    const alert=page.getByRole('alert')
    await expect(alert).toContainText('กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่')
    await expect(alert.getByRole('button',{name:'ลองใหม่'})).toBeEnabled()
    if(state==='scenario-error')await expect(page.locator('.fc-month').first()).toBeVisible()
    if(state==='month-error')await expect(page.locator('.fc-month')).toHaveCount(0)
    expect(await alert.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  }
})

test('empty reports and scenarios suggest a next step',async({page})=>{
  await page.goto('/e2e/harness.html?view=reports&state=empty')
  await page.getByRole('button',{name:'กระแสเงินสด',exact:true}).click()
  await expect(page.getByText(/ไม่มีรายการรับจ่ายในช่วงนี้/)).toBeVisible()
  await page.goto('/e2e/harness.html?view=planning&state=empty')
  await expect(page.getByText(/ยังไม่มีสถานการณ์ที่บันทึกไว้/)).toBeVisible()
})

test('dashboard distinguishes available cash from a negative forecast and links to the overdue row',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-20T06:00:00Z'))
  await page.goto('/e2e/harness.html?view=dashboard&state=cash-review')
  await expect(page.locator('.forecast-value')).toHaveText('฿6,600.00')
  await expect(page.locator('.forecast-hero')).not.toContainText('ติดลบ')
  await expect(page.getByText('เกินงบรวม ฿50.00')).toBeVisible()
  await expect(page.getByText('เกินกำหนด 1 รายการ รวม ฿3,250.00')).toBeVisible()
  await page.locator('a.overview-row').click()
  await expect(page.locator('.plan-event:focus')).toContainText('SPayLater')
})

test('ledger separates cash from pending and card amounts and supports keyboard recovery',async({page})=>{
  await page.goto('/e2e/harness.html?view=calendar')
  const row=(title:string)=>page.getByRole('article',{name:new RegExp('^'+title)})
  await expect(row('ยอดที่จ่ายแล้ว').locator('.ledger-amount')).toContainText('−฿3,250.00')
  for(const title of ['ค่าน้ำ','ซื้อด้วยบัตร']){
    await expect(row(title).locator('.ledger-amount')).not.toContainText('−')
  }
  const manage=page.getByRole('button',{name:'จัดการ ค่าน้ำ'})
  await manage.click()
  await page.getByRole('button',{name:'แก้ไข ค่าน้ำ'}).press('Escape')
  await expect(manage).toBeFocused()
  await page.getByRole('button',{name:'ค้นหาและกรอง'}).click()
  await page.getByRole('searchbox').fill('missing')
  await expect(page.getByText(/สรุปตามตัวกรอง/)).toContainText('0 รายการ')
  await page.getByRole('button',{name:'ล้างตัวกรองทั้งหมด'}).click()
  await expect(page.getByRole('article')).toHaveCount(4)
  await page.getByRole('tab',{name:'รายการทั้งหมด'}).press('ArrowRight')
  await expect(page.getByRole('tab',{name:'รอชำระ',selected:true})).toBeFocused()
  await page.keyboard.press('Home')
  await expect(page.getByRole('tabpanel',{name:'รายการทั้งหมด'})).toBeVisible()
})

test('mobile filters expose custom dates and single-category reports omit redundant charts',async({page})=>{
  await page.goto('/e2e/harness.html?view=calendar')
  await page.getByRole('button',{name:'ค้นหาและกรอง'}).click()
  await page.getByRole('button',{name:'กำหนดช่วง'}).click()
  await page.getByRole('button',{name:'ค้นหาและกรอง'}).click()
  await expect(page.getByRole('button',{name:'ใช้ช่วงนี้'})).toBeVisible()
  await page.goto('/e2e/harness.html?view=csv-reports')
  await expect(page.locator('.spending-total')).toContainText('฿9,900.00')
  await expect(page.locator('.category-breakdown')).toHaveCount(1)
  await expect(page.locator('.spending-ring,.category-breakdown progress')).toHaveCount(0)
})
