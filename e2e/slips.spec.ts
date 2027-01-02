import { expect,test } from '@playwright/test'

test('local K PLUS review keeps drafts, checks before saving and supports narrow screens',async({page})=>{
  await page.goto('/e2e/harness.html?view=slips&state=title-history')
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
      return {code:'004',amount:'427.22',date:'2026-12-10',time:'15:30',bank:'กสิกรไทย',heading:'โอนเงินสำเร็จ',
        sender:'',payee:'ชื่อจาก OCR',fee:'0.00',qr:'TEST000000'+file.size,printed:'TEST000000'+file.size}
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
  const title=page.getByRole('combobox',{name:'ชื่อรายการ (ไม่บังคับ)'})
  await expect(title).toHaveValue('ชื่อจาก OCR')
  await page.getByRole('button',{name:'ล้างชื่อ'}).click()
  await expect(title).toBeFocused()
  await expect(title).toHaveValue('')
  await page.getByRole('button',{name:'เลือกจากประวัติ'}).click()
  await page.getByRole('option',{name:'ร้านข้าวประจำ'}).click()
  await expect(title).toHaveValue('ร้านข้าวประจำ')
  await expect(amount).toHaveValue('432.10')
  const confirmation=page.waitForEvent('dialog')
  page.once('dialog',d=>d.dismiss())
  await page.keyboard.press('Escape')
  expect((await confirmation).message()).toContain('2 ใบ')
  await expect(amount).toHaveValue('432.10')
  await page.locator('.slip-strip button').nth(1).click()
  await expect(page.getByText('สลิปซ้ำกับใบก่อนหน้าในชุดนี้')).toBeVisible()
  await page.locator('.slip-strip button').first().click()
  await expect(amount).toHaveValue('432.10')
  await page.getByRole('combobox',{name:/^หมวดหมู่/}).selectOption('food')
  await page.getByRole('button',{name:'ตรวจรายการซ้ำ'}).click()
  await expect(page.getByText('ตรวจสอบก่อนบันทึก')).toBeVisible()
  await expect(page.getByText('รายจ่าย · ร้านข้าวประจำ')).toBeVisible()
  await expect(page.getByText(/saved/)).toHaveCount(0)
  await page.getByRole('button',{name:/ยืนยันรายจ่าย/}).click()
  await expect(page.getByText('saved 43210 2026-12-10')).toBeVisible()
})

test('KTB and K PLUS can share a reference and a self transfer can be skipped without saving',async({page})=>{
  await page.setViewportSize({width:360,height:760})
  await page.goto('/e2e/harness.html?view=slips')
  await page.route('**/features/slips/read.ts*',route=>route.fulfill({contentType:'text/javascript',body:`
    export async function openReader(){return {close(){},async read(file){
      const ktb=file.name==='ktb.png'
      return {code:ktb?'006':'004',amount:'8.49',date:'2026-12-10',time:'15:12',bank:ktb?'กรุงไทย':'กสิกรไทย',
        heading:'โอนเงินสำเร็จ',sender:'นายทดสอบดี ก***',payee:ktb?'นาย ทดสอบดี กขค':'ร้านค้า',
        toBank:'กสิกรไทย',fee:'0.00',qr:'A12abc12345678901',printed:'A12abc12345678901'}
    }}}
  `}))
  const image=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[multiple]').setInputFiles(['ktb.png','kplus.png'].map(name=>({name,mimeType:'image/png',buffer:Buffer.from(image,'base64')})))
  await expect(page.getByText('KTB → กสิกรไทย')).toBeVisible()
  const kind=page.getByRole('combobox',{name:'ประเภทรายการ'})
  await expect(kind).toHaveValue('self')
  await expect(page.getByRole('button',{name:'ตรวจรายการซ้ำ'})).toHaveCount(0)
  await kind.selectOption('expense')
  await expect(page.getByRole('checkbox',{name:'ยืนยันว่าไม่ใช่การโอนให้ตัวเอง'})).not.toBeChecked()
  await kind.selectOption('self')
  await page.locator('.slip-strip button').nth(1).click()
  await expect(kind).toHaveValue('expense')
  await page.locator('.slip-strip button').first().click()
  await page.getByRole('button',{name:/ข้ามโดยไม่เพิ่มยอด/}).click()
  await expect(page.getByText('KBank → กสิกรไทย')).toBeVisible()
  await expect(page.getByText(/saved|linked|paid/)).toHaveCount(0)
})

test('retrying the same slip fills missing OCR fields and preserves edits even after a failed attempt',async({page})=>{
  await page.goto('/e2e/harness.html?view=slips')
  await page.route('**/features/slips/read.ts*',route=>route.fulfill({contentType:'text/javascript',body:`
    let opened=0,partialRetries=0
    export async function openReader(){
      if(++opened===1)throw Error('language load failed')
      return {close(){},async read(file,retry){
        if(file.name!=='retry.png'||!retry)throw Error('expected retry of the original file')
        if(!retry.previous)return {code:'004',amount:'',date:'',time:'',bank:'กสิกรไทย',heading:'โอนเงินสำเร็จ',
          sender:'',payee:'',fee:'0.00',qr:'TEST00000012',printed:'TEST00000012'}
        if(++partialRetries===1)throw Error('worker failed during retry')
        if(opened!==3)throw Error('expected a fresh worker')
        return {...retry.previous,amount:'427.22',date:'2026-12-10',time:'15:30'}
      }}
    }
  `}))
  const image=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[multiple]').setInputFiles({name:'retry.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})
  const retry=page.getByRole('button',{name:'อ่านสลิปอีกครั้ง'})
  const amount=page.getByLabel('ยอดเงิน (บาท)')
  const date=page.getByLabel('วันที่',{exact:true})
  await expect(page.getByText(/อ่านรูปไม่ได้/)).toBeVisible()
  await retry.click()
  await expect(page.getByText(/อ่านยอดเงินและวันที่ไม่ออก/)).toBeVisible()
  await expect(date).toHaveValue('')
  await amount.fill('432.10')
  await page.getByRole('combobox',{name:'หมวดหมู่',exact:true}).selectOption('food')

  await retry.click()
  await expect(page.getByText(/อ่านรูปไม่ได้/)).toBeVisible()
  await expect(amount).toHaveValue('432.10')
  await retry.click()
  await expect(date).toHaveValue('2026-12-10')
  await expect(page.getByLabel('เวลา',{exact:true})).toHaveValue('15:30')
  await expect(amount).toHaveValue('432.10')
  await expect(retry).toHaveCount(0)
  await page.getByRole('button',{name:'ตรวจรายการซ้ำ'}).click()
  await page.getByRole('button',{name:/ยืนยันรายจ่าย/}).click()
  await expect(page.getByText('saved 43210 2026-12-10')).toBeVisible()
})
