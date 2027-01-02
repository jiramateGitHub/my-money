import jsQR from 'jsqr'
import { createWorker, PSM, OEM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import { miniQr, slipDate, slipMoney, type SlipRead } from './domain'

export async function openReader(){
  const langPath=new URL(import.meta.env.BASE_URL+'ocr/',document.baseURI).href
  // Tesseract reports language-loading errors through errorHandler even when createWorker stays pending.
  const worker=await new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve,reject)=>{
    void createWorker(['tha','eng'],OEM.LSTM_ONLY,{workerPath,corePath,langPath,cacheMethod:'none',workerBlobURL:false,errorHandler:reject})
      .then(resolve,reject)
  })
  async function read(file:File,retry?:{previous?:SlipRead}):Promise<SlipRead>{
    const previous=retry?.previous
    const image=await createImageBitmap(file)
    const page=document.createElement('canvas')
    try{
      if(Math.abs(image.height/image.width-1.26)>.15)throw Error('ใช้ภาพสลิป K PLUS หรือ Krungthai NEXT เต็มใบ แนวตั้ง ไม่ครอปขอบ')
      page.width=1110
      page.height=Math.round(image.height*1110/image.width)
      page.getContext('2d')!.drawImage(image,0,0,page.width,page.height)
    }finally{image.close()}
    const ctx=page.getContext('2d',{willReadFrequently:true})!
    const payload=previous?'':jsQR(ctx.getImageData(0,0,page.width,page.height).data,page.width,page.height,{inversionAttempts:'dontInvert'})?.data??''
    const decoded=miniQr(payload)
    const qr=decoded?.ref??''
    const crop=document.createElement('canvas')
    const c=crop.getContext('2d',{willReadFrequently:true})!
    async function line(x:number,y:number,right:number,bottom:number,chars='',contrast=true,alternate=false,mode=PSM.SINGLE_LINE){
      const width=right-x,height=bottom-y
      if(alternate){
        const scaledWidth=Math.ceil(width*1.5),scaledHeight=Math.ceil(height*1.5),padding=12
        crop.width=scaledWidth+padding*2;crop.height=scaledHeight+padding*2
        c.fillStyle='#fff';c.fillRect(0,0,crop.width,crop.height)
        c.drawImage(page,x,y,width,height,padding,padding,scaledWidth,scaledHeight)
      }else{
        crop.width=width;crop.height=height
        c.drawImage(page,-x,-y)
      }
      if(contrast){
        const p=c.getImageData(0,0,crop.width,crop.height)
        for(let i=0;i<p.data.length;i+=4){
          const gray=(p.data[i]*.299+p.data[i+1]*.587+p.data[i+2]*.114-95)*3
          p.data[i]=p.data[i+1]=p.data[i+2]=gray
        }
        c.putImageData(p,0,0)
      }
      await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:chars})
      const {data}=await worker.recognize(crop)
      return data.text.trim().replace(/(?<=[ก-๛.])[^\S\r\n]+(?=[ก-๛.])/g,'').replace(/ํา/g,'ำ')
    }
    const digits='0123456789'
    const validTime=(value:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?value:''
    // With no QR, check the source label before choosing a layout. Never infer a bank from aspect ratio.
    let source=''
    if(!previous&&!payload){
      await worker.reinitialize('tha')
      source=await line(180,392,650,461)
    }
    const code=previous?.code??(decoded?.code==='006'||(!payload&&!source.includes('กสิกรไทย'))?'006':'004')
    const ktb=code==='006'
    if(ktb){
      const original=await createImageBitmap(file)
      try{
        page.width=981
        page.height=Math.round(original.height*981/original.width)
        ctx.drawImage(original,0,0,page.width,page.height)
      }finally{original.close()}
    }
    const alternate=!!retry
    const readAmount=async()=>slipMoney(ktb
      ?await line(330,958,865,1045,digits+'.,',!alternate,alternate)
      :await line(110,911,706,991,digits+'.,',!alternate,alternate))
    async function readDate(){
      if(!alternate){
        await worker.reinitialize('tha')
        return slipDate(ktb?await line(582,1130,821,1195,'',false):await line(177,140,406,211,'',false))
      }
      await worker.reinitialize('tha+eng')
      // Read the entire timestamp row, where the date can extend beyond the original crop.
      const row=ktb?await line(535,1128,970,1212,'',false,true):await line(120,138,750,250,'',false,true)
      const date=slipDate(row)
      if(date)return date
      const text=ktb?await line(510,1110,974,1230,'',true,true,PSM.SPARSE_TEXT):await line(100,120,820,266,'',true,true,PSM.SPARSE_TEXT)
      const dates=[...new Set(text.split('\n').map(slipDate).filter(Boolean))]
      return dates.length===1?dates[0]:''
    }
    if(previous){
      let {amount,date}=previous
      if(!amount){await worker.reinitialize('eng');amount=await readAmount()}
      if(!date)date=await readDate()
      return {...previous,amount,date}
    }
    if(ktb){
      await worker.reinitialize('eng')
      const amount=await readAmount()
      const fee=slipMoney(await line(340,1052,865,1124,digits+'.,'))
      const time=validTime(await line(850,1130,955,1195,digits+':'))
      const printed=await line(352,310,710,372,'',false)
      const account=await line(175,868,490,921,digits+'Xx-')
      const toDigits=/^[Xx-]+(\d{3}-\d)$/.exec(account)?.[1]
      const date=await readDate()
      if(alternate)await worker.reinitialize('tha')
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
    const amount=await readAmount()
    const fee=slipMoney(await line(350,1071,706,1135,digits+'.,'))
    const time=await line(407,140,542,211,digits+':')
    const printed=await line(100,1210,800,1275,digits+'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    const date=await readDate()
    if(alternate)await worker.reinitialize('tha')
    const heading=await line(180,43,650,138)
    const bank=source||await line(180,392,650,461)
    const sender=await line(180,310,800,390)
    await worker.reinitialize('tha+eng')
    const payee=await line(180,582,1030,675)
    return {code:'004',amount,fee,date,time:validTime(time),printed,qr,heading,bank,sender,payee,foreign:!!payload&&!qr}
  }
  return {read,close:()=>worker.terminate()}
}
