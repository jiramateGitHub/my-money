import { test,expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({timezoneId:'UTC'})

test.beforeEach(async({page})=>{
  // Already December 31 in Bangkok while the browser still has December 30.
  await page.clock.setFixedTime(new Date('2026-12-30T17:30:00Z'))
})

test('annual report matches the selected Bangkok year for cash, card spending and CSV',async({page})=>{
  await page.setViewportSize({width:320,height:800})
  await page.goto('/e2e/harness.html?view=reports&restored2026')
  await page.getByRole('button',{name:'เดือนก่อน',exact:true}).click()
  await page.getByRole('button',{name:'ทั้งปี',exact:true}).click()
  const year=page.getByRole('spinbutton',{name:'ปี ค.ศ.'})
  await year.fill('2025')
  await page.getByRole('button',{name:'แสดงปีที่เลือก'}).click()
  await expect(page.getByText('1 ม.ค. 2025 – 31 ธ.ค. 2025')).toBeVisible()
  await year.fill('2026')
  await page.getByRole('button',{name:'แสดงปีที่เลือก'}).click()
  await expect(page.getByText('1 ม.ค. 2026 – 31 ธ.ค. 2026')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  await expect(page.getByText(/^ซื้อผ่านบัตร\s+฿/)).toHaveText('ซื้อผ่านบัตร ฿1,000.00')
  await expect(page.locator('.report-total')).toHaveText('฿1,000.00')
  await page.getByRole('button',{name:'กระแสเงินสด',exact:true}).click()
  const cash=page.getByRole('table',{name:'กระแสเงินสดรายเดือน'})
  await expect(cash.locator('tbody tr')).toHaveCount(12)
  await expect(cash.getByRole('row',{name:/รวมทั้งปี/}).getByRole('cell')).toHaveText(['฿387,482.57','฿61,551.88','฿325,930.69'])
  await page.getByRole('button',{name:'หนี้และบัตร',exact:true}).click()
  await expect(page.getByText('เงินสดชำระหนี้ / บัตร',{exact:true}).locator('..')).toContainText('฿61,551.88')
  await expect(page.getByText('ยอดชำระที่จำแนกไม่ได้',{exact:true}).locator('..')).toContainText('฿60,551.88')
  await expect(page.getByText('ยอดซื้ออื่นที่รับรู้จากใบแจ้งยอด',{exact:true}).locator('..')).toContainText('฿0.00')

  const downloading=page.waitForEvent('download')
  await page.getByRole('button',{name:'CSV',exact:true}).click()
  const download=await downloading
  expect(download.suggestedFilename()).toBe('my-money-transactions-2026-01-01_2026-12-31.csv')
  const csv=await readFile(await download.path(),'utf8')
  const rows=csv.trim().split(/\r?\n/).slice(1)
  expect(rows).toHaveLength(26)
  const dates=rows.map(row=>row.split(',')[0].replaceAll('"',''))
  expect([dates[0],dates.at(-1)]).toEqual(['2026-12-31','2026-01-01'])
  expect(dates.every(date=>date.startsWith('2026-'))).toBe(true)
  expect(rows.filter(row=>row.includes('ชำระบัตร KBank ย้อนหลัง (จำลอง)'))).toHaveLength(11)

  await page.getByRole('button',{name:'รายเดือน',exact:true}).click()
  await expect(page.getByText('1 พ.ย. 2026 – 30 พ.ย. 2026')).toBeVisible()
  await expect(page.getByText('เงินสดชำระหนี้ / บัตร',{exact:true}).locator('..')).toContainText('฿5,551.88')
})

test('planning shows booked salaries without finance history and preserves current and future forecasts',async({page})=>{
  await page.setViewportSize({width:320,height:800})
  await page.goto('/e2e/harness.html?view=planning&restored2026')
  await expect(page.getByRole('table',{name:'รายรับจริงย้อนหลัง'})).toHaveCount(0)
  await page.getByText('รายรับจริงย้อนหลัง',{exact:true}).click()
  const history=page.getByRole('table',{name:'รายรับจริงย้อนหลัง'})
  await expect(history.locator('tbody tr')).toHaveCount(11)
  await expect(history.locator('tbody td')).toHaveText(Array.from({length:11},(_,i)=>`฿${(31000+i*100).toLocaleString('en-US')}.00`))
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  const december=page.locator('.fc-month').filter({has:page.getByText('ธันวาคม 2026',{exact:true})})
  await expect(december.locator(':scope > summary')).toContainText('รายรับคาดการณ์ ฿38,482.57')
  await december.locator(':scope > summary').click()
  await december.getByText('รับแล้ว',{exact:true}).click()
  const salary=december.locator('.fc-line').filter({hasText:/^เงินเดือนทดสอบ/})
  await expect(salary).toHaveCount(1)
  await expect(salary).toContainText('฿38,482.57')
  const january=page.locator('.fc-month').filter({has:page.getByText('มกราคม 2027',{exact:true})})
  await expect(january.locator(':scope > summary')).toContainText('รายรับคาดการณ์ ฿41,000.00')

  await page.clock.setFixedTime(new Date('2026-12-31T17:30:00Z'))
  await page.reload()
  await page.getByText('รายรับจริงย้อนหลัง',{exact:true}).click()
  await expect(history.locator('tbody tr')).toHaveCount(12)
  await expect(history.getByRole('row',{name:/ธันวาคม 2026/}).getByRole('cell')).toHaveText('฿38,482.57')
})
