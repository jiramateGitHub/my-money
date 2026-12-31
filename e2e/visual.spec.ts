import { expect,test } from '@playwright/test'
import type { Locator,Page } from '@playwright/test'

test.use({timezoneId:'Asia/Bangkok',locale:'th-TH',reducedMotion:'reduce',viewport:{width:390,height:844}})

test.beforeEach(async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-31T05:00:00Z'))
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort())
})

async function checkRegion(page:Page,region:Locator,name:string){
  await expect(region).toBeVisible()
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined))
  await region.scrollIntoViewIfNeeded()
  await expect.poll(()=>region.evaluate(el=>{
    const box=el.getBoundingClientRect()
    return box.left>=-1&&box.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1&&
      document.documentElement.scrollWidth<=innerWidth
  })).toBe(true)
  // Font rasterization differs by OS and engine. Keep geometry checks on every platform.
  const {browserName,channel}=test.info().project.use
  if(process.platform==='win32'&&(!browserName||browserName==='chromium')&&!channel){
    await expect(region).toHaveScreenshot(name+'.png',{animations:'disabled',caret:'hide',maxDiffPixelRatio:0.002})
  }
}

for(const [route,selector] of [
  ['', '.forecast-hero'],['transactions','.ledger-toolbar'],['planning','.fc-month'],
  ['reports','.report-period-panel'],['settings','.settings-jumps'],
]){
  test('mobile layout and large text: '+(route||'dashboard'),async({page})=>{
    await page.goto('/e2e/harness.html?view=shell&restored2026#/'+route)
    const region=page.locator(selector).first()
    await checkRegion(page,region,route||'dashboard')
    await page.setViewportSize({width:320,height:568})
    await page.evaluate(()=>{document.documentElement.style.fontSize='200%'})
    await expect.poll(()=>region.evaluate(el=>[document.documentElement,el,...el.querySelectorAll('button')]
      .filter(node=>node.scrollWidth>node.clientWidth+1)
      .map(node=>[node.tagName,node.className,node.clientWidth,node.scrollWidth]))).toEqual([])
    const add=page.locator('.bottom-nav').getByLabel('เพิ่มรายจ่าย')
    await expect(add).toBeInViewport({ratio:1})
    await add.click()
    await expect(page.getByLabel('จำนวนเงิน (บาท)')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(region).toBeVisible()
  })
}

test.describe('touch and rotation',()=>{
  test.use({hasTouch:true})
  test('quick add keeps the draft through rotation and restores settings',async({page})=>{
    await page.goto('/e2e/harness.html?view=shell#/settings')
    await page.locator('.bottom-nav').getByLabel('เพิ่มรายจ่าย').tap()
    const amount=page.getByLabel('จำนวนเงิน (บาท)')
    await amount.tap()
    await amount.fill('325')
    await page.setViewportSize({width:844,height:390})
    await expect(amount).toHaveValue('325')
    await expect(amount).toBeInViewport({ratio:1})
    page.once('dialog',dialog=>dialog.accept())
    await page.getByRole('button',{name:'ยกเลิก',exact:true}).tap()
    await expect(page).toHaveURL(/#\/settings$/)
    await page.setViewportSize({width:1366,height:768})
    await expect(page.locator('.bottom-nav')).toBeHidden()
    await expect(page.locator('.sidebar nav').getByLabel('ตั้งค่า')).toHaveAttribute('aria-current','page')
  })
})

for(const kind of ['entry','split','payment']){
  test('financial dialog: '+kind,async({page})=>{
    const view=kind==='entry'?'expense':kind==='payment'?'history':'shell&state=cash-review#/transactions'
    await page.goto('/e2e/harness.html?view='+view)
    if(kind==='split'){
      await page.locator('.ledger-manage').first().click()
      await page.getByRole('button',{name:'แยกรายการ'}).click()
      await page.getByLabel('จำนวนเงินส่วนที่ 1').fill('65')
    }else if(kind==='payment'){
      await page.getByRole('button',{name:'ดูรายการรอชำระ'}).click()
      await page.getByRole('button',{name:'จ่ายบางส่วน'}).click()
      await page.getByLabel('ยอดชำระ (บาท)').fill('250')
    }
    const dialog=page.getByRole('dialog')
    await checkRegion(page,dialog,kind)
    await page.setViewportSize({width:667,height:320})
    await expect(dialog.locator('button[type=submit]')).toBeInViewport({ratio:1})
    await expect(dialog.locator('.editor-body')).toBeVisible()
  })
}
