import { test,expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('transaction and report downloads open in the same CSV importer without conversion',async({page})=>{
  const files:Buffer[]=[]
  for(const view of ['calendar','csv-reports']){
    await page.goto('/e2e/harness.html?view='+view)
    const downloading=page.waitForEvent('download')
    await page.getByRole('button',{name:'CSV',exact:true}).click()
    const download=await downloading
    expect(download.suggestedFilename()).toMatch(/^my-money-transactions-.*\.csv$/)
    files.push(await readFile(await download.path()))
  }
  expect(files[0]).toEqual(files[1])
  await page.setViewportSize({width:360,height:800})
  await page.goto('/e2e/harness.html?view=csv-import')
  await page.getByRole('button',{name:'นำเข้า CSV'}).click()
  const dialog=page.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles({name:'export.csv',mimeType:'text/csv',buffer:files[0]})
  await expect(dialog).toContainText('My Money CSV รุ่น 1 · 4 แถว')
  await expect(dialog.getByRole('button',{name:'ตรวจตัวอย่างและรายการซ้ำ'})).toBeEnabled()
  // Stop before the explicit server read. The repository tests cover confirmation with the mock SDK.
})
