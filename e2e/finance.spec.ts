import { test, expect } from '@playwright/test'

const widths=[360,390,768,1024,1440]

test('long card and installment names wrap without pushing mobile actions off screen',async({page})=>{
  for(const view of ['due','debt']){
    await page.goto('/e2e/harness.html?view='+view+'&longNames')
    if(view==='debt')await page.locator('.plan-summary-trigger').click()
    const section=page.locator(view==='due'?'.statement-block .panel-head':'details.panel[open]')
    await expect(section).toContainText((view==='due'?'CreditCard':'Smartphone').repeat(9))
    await page.evaluate(()=>document.fonts.ready)
    for(const width of [360,390]){
      await page.setViewportSize({width,height:740})
      expect(await section.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
      if(view==='due'){
        await section.scrollIntoViewIfNeeded()
        await expect(section.getByRole('button')).toBeInViewport({ratio:1})
      }
    }
  }
})

test('expense and installment controls use the dialog width and keep dates aligned',async({page})=>{
  await page.goto('/e2e/harness.html?view=expense')
  await page.getByRole('button',{name:'บัตรเครดิต'}).click()
  for(const mode of ['ผ่อนสินค้า','ถอนเงินผ่อน']){
    await page.getByRole('button',{name:mode,exact:true}).click()
    const form=page.locator('.origin-form')
    await expect(form).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    for(const width of [320,360,390,480,601,768,1024,1440]){
      await page.setViewportSize({width,height:800})
      const layout=await form.evaluate(el=>{
        const amount=el.querySelector('input[inputmode=decimal]')!.getBoundingClientRect()
        const date=el.querySelector('.date-field .select-trigger')!.getBoundingClientRect()
        const body=el.closest('.editor-body')!
        return {gap:el.parentElement!.clientWidth-el.clientWidth,overflow:body.scrollWidth-body.clientWidth,
          height:date.height-amount.height,offset:date.top-amount.top}
      })
      expect(layout.gap).toBeLessThanOrEqual(1)
      expect(layout.overflow).toBeLessThanOrEqual(1)
      expect(Math.abs(layout.height)).toBeLessThanOrEqual(1)
      if(width>=360)expect(Math.abs(layout.offset)).toBeLessThanOrEqual(1)
    }
  }
})

for(const width of widths){
  test(`isolated finance views have no overflow at ${width}px`, async({page})=>{
    await page.setViewportSize({width,height:900})
    for(const view of ['expense','paylater','due','debt','whatif','dashboard','reports','planning','transactions']){
      await page.goto('/e2e/harness.html?view='+view)
      await expect(page.getByText('ชุดทดสอบแยก ไม่เชื่อมบัญชีจริง')).toBeVisible()
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1)
      expect(overflow, view+' overflow at '+width).toBeFalsy()
    }
  })
}

test('ordinary expense editor stays short and credit modes appear after choosing card', async({page})=>{
  await page.goto('/e2e/harness.html?view=expense')
  await expect(page.getByLabel('จำนวนเงิน (บาท)')).toBeVisible()
  await page.getByRole('button',{name:'บัตรเครดิต'}).click()
  await expect(page.getByRole('button',{name:'ซื้อเต็มจำนวน'})).toBeVisible()
  await page.getByRole('button',{name:'ผ่อนสินค้า'}).click()
  await expect(page.getByLabel('ยอดซื้อ (บาท)')).toBeVisible()
  await page.getByRole('button',{name:'ถอนเงินผ่อน'}).click()
  await expect(page.getByLabel('ยอดถอน (บาท)')).toBeVisible()
})

test('pay later paste fills three months and save does not warn about unsaved changes', async({page})=>{
  await page.goto('/e2e/harness.html?view=paylater')
  const first=page.getByLabel(/ยอดบิล /).first()
  await first.click()
  await first.evaluate((el,text)=>{
    const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()})
    event.clipboardData?.setData('text',text)
    el.dispatchEvent(event)
  }, '3850\n2600\n1480')
  await expect(page.getByLabel(/ยอดบิล /)).toHaveCount(3)
  await expect(page.getByText('รวมยอดล่าสุด ฿7,930.00')).toBeVisible()
  page.once('dialog', dialog=>{throw new Error('unexpected confirm: '+dialog.message())})
  await page.getByRole('button',{name:'บันทึก'}).click()
  await expect(page.getByText('ปิด Pay Later')).toBeVisible()
})

test('debt tab groups cards, installments and pay later', async({page})=>{
  await page.goto('/e2e/harness.html?view=debt')
  await expect(page.getByRole('heading',{name:'บัตรเครดิต'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'สินค้าผ่อนและเงินกู้'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Pay Later'})).toBeVisible()
  await expect(page.getByRole('link',{name:'อัปเดตยอด'})).toBeVisible()
})

test('changing only the name keeps withheld fees out of installments',async({page})=>{
  await page.goto('/e2e/harness.html?view=rename')
  await page.getByLabel('ชื่อรายการ').fill('Renamed')
  await page.getByRole('button',{name:'บันทึกแผน'}).click()
  await expect(page.getByText('Renamed 1200000')).toBeVisible()
})
test('selecting cash again resets card treatment and keeps the amount',async({page})=>{
  await page.goto('/e2e/harness.html?view=expense')
  await page.getByLabel('จำนวนเงิน (บาท)').fill('345')
  for(const name of ['บัตรเครดิต','ผ่อนสินค้า','เงินสด / โอน / เดบิต'])await page.getByRole('button',{name,exact:true}).click()
  await expect(page.getByLabel('จำนวนเงิน (บาท)')).toHaveValue('345')
  await expect(page.getByText('วิธีชำระ (ไม่บังคับ)',{exact:true})).toBeVisible()
})
test('debt shortcut opens and reopens the provider editor in the same route',async({page})=>{
  await page.goto('/e2e/harness.html?view=transactions')
  for(let i=0;i<2;i++){
    await page.getByRole('link',{name:'อัปเดตยอด',exact:true}).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button',{name:'ยกเลิก'}).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})
test('comparison shows proceeds, repayments and restores the editor',async({page})=>{
  await page.goto('/e2e/harness.html?view=planning')
  await page.getByRole('button',{name:'เปรียบเทียบ'}).first().click()
  const rows=page.locator('tbody tr')
  await expect(rows.first().locator('td').nth(3)).toHaveText('฿29,100.00')
  await expect(rows.nth(1).locator('td').nth(3)).toHaveText('-฿2,500.00')
  await page.getByRole('button',{name:'แก้ไขสถานการณ์'}).click()
  await expect(page.getByLabel('ยอดถอน (บาท)')).toHaveValue('30000.00')
  await expect(page.getByLabel('ค่าธรรมเนียม (บาท)',{exact:true})).toHaveValue('900.00')
})
test('income conversion prefills a single real entry',async({page})=>{
  await page.goto('/e2e/harness.html?view=income')
  await expect(page.getByLabel('จำนวนเงิน (บาท)')).toHaveValue('5000.00')
  await expect(page.getByLabel('ชื่อรายการ',{exact:true})).toHaveValue('โบนัส')
})

test('other providers retain their drafts and block accidental close',async({page})=>{
  await page.goto('/e2e/harness.html?view=paylater')
  const amount=page.getByLabel(/ยอดบิล /).first()
  await amount.fill('4123')
  const select=async(name:string)=>{
    await page.getByRole('button',{name:/ผู้ให้บริการ/}).click()
    await page.getByRole('option',{name}).click()
  }
  await select('Other Later')
  let prompted=false
  page.on('dialog',async dialog=>{prompted=true;await dialog.dismiss()})
  await page.getByRole('button',{name:'ยกเลิก'}).click()
  expect(prompted).toBe(true)
  await select('SPayLater')
  await expect(amount).toHaveValue('4123')
})
test('paid bills retain payment history and unsettled statements have edit and delete actions',async({page})=>{
  await page.goto('/e2e/harness.html?view=history')
  await page.getByText(/ชำระครบแล้ว [(]/).click()
  await page.getByText(/ประวัติชำระ/).click()
  await expect(page.getByRole('button',{name:'แก้ไขยอดชำระ ยอดที่จ่ายแล้ว'})).toBeVisible()
  await page.getByRole('button',{name:'แก้ไขใบแจ้งยอด'}).click()
  await expect(page.getByRole('dialog')).toHaveAccessibleName('แก้ไขใบแจ้งยอด')
  await page.getByRole('button',{name:'ยกเลิก'}).click()
  await page.getByRole('button',{name:'ลบใบแจ้งยอด'}).click()
  await page.getByRole('button',{name:'ยืนยันลบ'}).click()
  await expect(page.getByText('ลบบิลจำลอง')).toBeVisible()
})

test('future cash proceeds enter only the disbursement month and carry through the cumulative difference',async({page})=>{
  await page.goto('/e2e/harness.html?view=planning')
  await page.getByRole('button',{name:'เปรียบเทียบ'}).nth(1).click()
  const rows=page.locator('tbody tr')
  await expect(rows.nth(0).locator('td').nth(3)).toHaveText('฿0.00')
  await expect(rows.nth(1).locator('td').nth(3)).toHaveText('฿29,100.00')
  await expect(rows.nth(2).locator('td').nth(4)).toHaveText('฿26,600.00')
})

test('reports isolate the selected analysis from dashboard actions',async({page})=>{
  await page.goto('/e2e/harness.html?view=reports')
  await expect(page.getByRole('heading',{name:'ค่าใช้จ่ายตามหมวดหมู่'})).toBeVisible()
  await page.getByRole('button',{name:'ทริป',exact:true}).click()
  await expect(page.getByRole('heading',{name:'สรุปรายจ่ายตามทริป'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'ค่าใช้จ่ายตามหมวดหมู่'})).toHaveCount(0)
  await page.getByRole('button',{name:'กระแสเงินสด',exact:true}).click()
  await expect(page.getByRole('heading',{name:'กระแสเงินสดรายเดือน'})).toBeVisible()
})

test('legacy plan shows purchase price instead of the monthly payment',async({page})=>{
  await page.goto('/e2e/harness.html?view=debt')
  await page.locator('summary').getByText('โทรศัพท์',{exact:true}).click()
  await page.getByRole('button',{name:'เพิ่มข้อมูลการซื้อ'}).click()
  await expect(page.getByRole('textbox',{name:/ราคาซื้อรวม/})).toHaveValue('12000.00')
  await expect(page.getByRole('checkbox',{name:/ตรวจแล้ว/})).not.toBeChecked()
})

test('monthly forecast drills down into installments, comparisons and the matching editors',async({page})=>{
  const open=async()=>{
    await page.goto('/e2e/harness.html?view=drill')
    const month=page.locator('.fc-month').nth(1)
    await month.locator(':scope > summary').click()
    await month.locator('summary').filter({hasText:'บัตรทดสอบ'}).click()
    await expect(month.getByText(/งวด 1\/6/)).toBeVisible()
    await expect(page.locator('.fc-month').nth(6)).toContainText('งวดสุดท้าย')
    return month
  }
  const month=await open()
  await page.getByRole('button',{name:'เปรียบเทียบ'}).first().click()
  await page.locator('.fc-comparison tbody button').nth(1).click()
  const simulation=page.locator('.fc-expanded')
  await expect(simulation.getByRole('link')).toHaveCount(0)
  await simulation.locator('summary').filter({hasText:'บัตรทดสอบ'}).click()
  await expect(simulation).toContainText('ทดลองเงินกู้')
  for(const width of [320,...widths]){
    await page.setViewportSize({width,height:820})
    expect(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.fc-body,.fc-month,.fc-comparison,.fc-line,summary')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth,el.textContent?.slice(0,25)])),String(width)).toEqual([])
  }
  await month.getByRole('link',{name:'ไปชำระ'}).last().click()
  await expect(page.getByRole('dialog')).toContainText('โทรศัพท์')
  await (await open()).getByRole('link',{name:'ไปชำระ'}).first().click()
  await expect(page.getByRole('dialog').locator('input[inputmode=decimal]').first()).toHaveValue(/^3500(\.00)?$/)
  await (await open()).getByRole('link',{name:'แก้ไขแผน'}).click()
  await expect(page.getByRole('dialog').locator('input[value=โทรศัพท์]')).toBeVisible()
})
