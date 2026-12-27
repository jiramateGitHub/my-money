import { expect,test } from '@playwright/test'

test('local K PLUS review keeps drafts, checks before saving and supports narrow screens',async({page})=>{
  await page.goto('/e2e/harness.html?view=slips')
  const data=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=1110;canvas.height=1400
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#fff';ctx.fillRect(0,0,1110,1400)
    ctx.fillStyle='#444';ctx.font='64px Arial';ctx.fillText('427.22',477,970)
    ctx.font='40px Arial';ctx.fillText('0.00',600,1119)
    return canvas.toDataURL().split(',')[1]
  })
  // Isolate layout and the confirmation flow from changes to the OCR model.
  await page.route('**/features/slips/read.ts*',route=>route.fulfill({contentType:'text/javascript',body:`
    export async function openReader(){return {close(){},async read(file){
      return {amount:'427.22',date:'2026-12-10',time:'15:30',bank:'กสิกรไทย',heading:'โอนเงินสำเร็จ',
        sender:'',payee:'',fee:'0.00',qr:'TEST000000'+file.size,printed:'TEST000000'+file.size}
    }}}
  `}))
  const sample={name:'one.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')}
  await page.locator('input[multiple]').setInputFiles([sample,{...sample,name:'two.png'}])
  const amount=page.getByLabel('ยอดเงิน (บาท)')
  await expect(amount).toHaveValue('427.22')
  for(const width of [360,390,768,1280]){
    await page.setViewportSize({width,height:740})
    expect(await page.locator('.slip-layout:visible').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await amount.fill('432.10')
  await page.locator('.slip-strip button').nth(1).click()
  await expect(page.getByText('สลิปซ้ำกับใบก่อนหน้าในชุดนี้')).toBeVisible()
  await page.locator('.slip-strip button').first().click()
  await expect(amount).toHaveValue('432.10')
  await page.getByRole('combobox',{name:'หมวดหมู่',exact:true}).selectOption('food')
  await page.getByRole('button',{name:'ตรวจรายการซ้ำ'}).click()
  await expect(page.getByText('ตรวจสอบก่อนบันทึก')).toBeVisible()
  await expect(page.getByText(/saved/)).toHaveCount(0)
  await page.getByRole('button',{name:/ยืนยันรายจ่าย/}).click()
  await expect(page.getByText('saved 43210 2026-12-10')).toBeVisible()
})
