import jsQR from 'jsqr'
import { createWorker, PSM, OEM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import { miniQr, slipDate, slipMoney, type SlipRead } from './domain'

export async function openReader(){
  const langPath=new URL(import.meta.env.BASE_URL+'ocr/',document.baseURI).href
  const worker=await createWorker(['tha','eng'],OEM.LSTM_ONLY,{workerPath,corePath,langPath,cacheMethod:'none',workerBlobURL:false,errorHandler:()=>{}})
  async function read(file:File):Promise<SlipRead>{
    const image=await createImageBitmap(file)
    const page=document.createElement('canvas')
    try{
      if(Math.abs(image.height/image.width-1.26)>.15)throw Error('ใช้ภาพสลิป K PLUS หรือ Krungthai NEXT เต็มใบ แนวตั้ง ไม่ครอปขอบ')
      page.width=1110
      page.height=Math.round(image.height*1110/image.width)
      page.getContext('2d')!.drawImage(image,0,0,page.width,page.height)
    }finally{image.close()}
    const ctx=page.getContext('2d',{willReadFrequently:true})!
    const pixels=ctx.getImageData(0,0,page.width,page.height)
    const payload=jsQR(pixels.data,page.width,page.height,{inversionAttempts:'dontInvert'})?.data??''
    const decoded=miniQr(payload)
    const qr=decoded?.ref??''
    const crop=document.createElement('canvas')
    const c=crop.getContext('2d',{willReadFrequently:true})!
    async function line(x:number,y:number,right:number,bottom:number,chars='',contrast=true){
      crop.width=right-x;crop.height=bottom-y
      c.drawImage(page,-x,-y)
      if(contrast){
        const p=c.getImageData(0,0,crop.width,crop.height)
        for(let i=0;i<p.data.length;i+=4){
          const gray=(p.data[i]*.299+p.data[i+1]*.587+p.data[i+2]*.114-95)*3
          p.data[i]=p.data[i+1]=p.data[i+2]=gray
        }
        c.putImageData(p,0,0)
      }
      await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE,tessedit_char_whitelist:chars})
      const {data}=await worker.recognize(crop)
      return data.text.trim().replace(/(?<=[ก-๛.])\s+(?=[ก-๛.])/g,'').replace(/ํา/g,'ำ')
    }
    const digits='0123456789'
    const validTime=(value:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?value:''
    // With no QR, check the source label before choosing a layout. Never infer a bank from aspect ratio.
    let source=''
    if(!payload){
      await worker.reinitialize('tha')
      source=await line(180,392,650,461)
    }
    if(decoded?.code==='006'||(!payload&&!source.includes('กสิกรไทย'))){
      const original=await createImageBitmap(file)
      try{
        page.width=981
        page.height=Math.round(original.height*981/original.width)
        ctx.drawImage(original,0,0,page.width,page.height)
      }finally{original.close()}
      await worker.reinitialize('eng')
      const amount=slipMoney(await line(330,958,865,1045,digits+'.,'))
      const fee=slipMoney(await line(340,1052,865,1124,digits+'.,'))
      const time=validTime(await line(850,1130,955,1195,digits+':'))
      const printed=await line(352,310,710,372,'',false)
      const account=await line(175,868,490,921,digits+'Xx-')
      const toDigits=/^[Xx-]+(\d{3}-\d)$/.exec(account)?.[1]
      await worker.reinitialize('tha')
      const date=slipDate(await line(582,1130,821,1195,'',false))
      const bank=await line(178,531,470,592)
      const toBank=await line(178,807,470,868)
      const sender=await line(175,463,920,530)
      const payee=await line(175,738,920,809)
      const heading=await line(175,236,685,309,'',false)
      return {code:'006',amount,fee,time,printed,qr,date,bank,toBank,toDigits,sender,payee,heading,
        foreign:!qr&&!bank.includes('กรุงไทย')}
    }
    // K PLUS transfer/payment layout at 1110px wide.
    await worker.reinitialize('eng')
    const amount=slipMoney(await line(110,911,706,991,digits+'.,'))
    const fee=slipMoney(await line(350,1071,706,1135,digits+'.,'))
    const time=await line(407,140,542,211,digits+':')
    const printed=await line(100,1210,800,1275,digits+'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    await worker.reinitialize('tha')
    const date=slipDate(await line(177,140,406,211,'',false))
    const heading=await line(180,43,650,138)
    const bank=source||await line(180,392,650,461)
    const sender=await line(180,310,800,390)
    await worker.reinitialize('tha+eng')
    const payee=await line(180,582,1030,675)
    return {code:'004',amount,fee,date,time:validTime(time),printed,qr,heading,bank,sender,payee,foreign:!!payload&&!qr}
  }
  return {read,close:()=>worker.terminate()}
}
