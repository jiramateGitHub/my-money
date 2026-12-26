import { z } from 'zod'
import { currentMonth,dateLabel } from '../../lib/dates'

const name = z.string().trim().min(1,'กรุณาระบุชื่อ').max(100)
const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)
const minor = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).refine(value => {
  const parsed = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === value
}, 'วันที่ไม่ถูกต้อง')
const day = z.number().int().min(1).max(31)
const order = z.number().int().nonnegative().max(9999)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const meta = {schemaVersion:z.literal(1),revision:z.number().int().min(1)}
const childSchema = z.object({id,name,sortOrder:order,archived:z.boolean()})
export const categorySchema = z.object({
  id,name,type:z.enum(['income','expense']),purpose:z.enum(['salary','extra','credit','other']).optional(),
  icon:z.string().min(1).max(24),color,sortOrder:order,archived:z.boolean(),children:z.array(childSchema).max(100),
})
export const methodKinds = ['cash','bank','debit','credit','paylater','other'] as const
export const methodSchema = z.object({
  id,name,kind:z.enum(methodKinds),provider:z.string().trim().max(100),color,sortOrder:order,archived:z.boolean(),
  card:z.object({limitMinor:minor.nullable(),cutDay:day,payDay:day}).optional(),
  paylater:z.object({dueDay:day}).optional(),
}).refine(item => (item.kind==='credit') === Boolean(item.card), 'บัตรเครดิตต้องมีข้อมูลรอบบิล')
  .refine(item => item.kind==='paylater' || !item.paylater, 'ข้อมูลรอบ Pay Later ใช้กับผู้ให้บริการ Pay Later เท่านั้น')
export const tripSchema=z.object({id,name,startDate:date.nullable(),archived:z.boolean()})
export const tripsSchema=z.object({...meta,items:z.array(tripSchema).max(500)})
export type Trip=z.infer<typeof tripSchema>
export const tripLabel=(trip:Trip)=>trip.name+(trip.startDate?' · '+dateLabel(trip.startDate):'')+(trip.archived?' (เก็บถาวร)':'')
export const compareTripsByStartDate=(a:Trip,b:Trip)=>
  (b.startDate??'').localeCompare(a.startDate??'')||a.name.localeCompare(b.name,'th')||a.id.localeCompare(b.id)
export const categoriesSchema = z.object({...meta,items:z.array(categorySchema).max(200)})
export const methodsSchema = z.object({...meta,items:z.array(methodSchema).max(100)})
export const preferencesSchema = z.object({...meta,locale:z.literal('th-TH'),currency:z.literal('THB'),timezone:z.literal('Asia/Bangkok'),forecastMonths:z.union([z.literal(6),z.literal(12)])})
export const profileSchema = z.object({...meta,displayName:name})
export const financeSchema = z.object({
  ...meta,effectiveMonth:month,salaryMinor:minor,salaryDay:day,salaryCategoryId:id,
  extraMinor:minor,extraDay:day,extraCategoryId:id,
  additions:z.array(z.object({id,date,name,amountMinor:minor.positive(),categoryId:id})).max(100),
  livingMinor:minor,otherMinor:minor,targetMinor:minor,categoryBudgets:z.record(id,minor),
  openingCashMinor:minor.nullable(),openingMonth:month,
}).refine(value=>Object.values(value.categoryBudgets).reduce((a,b)=>a+b,0)<=value.livingMinor,'งบหมวดรวมต้องไม่เกินงบใช้จ่ายทั่วไป')
export const schemas={profile:profileSchema,categories:categoriesSchema,methods:methodsSchema,trips:tripsSchema,preferences:preferencesSchema,finance:financeSchema}
export type Workspace = {[K in keyof typeof schemas]:z.infer<(typeof schemas)[K]>}
export type Category=z.infer<typeof categorySchema>
export type PaymentMethod=z.infer<typeof methodSchema>
export type Finance=z.infer<typeof financeSchema>
export type WorkspaceKey=keyof Workspace
export type Change={[K in WorkspaceKey]:{key:K;value:Workspace[K]}}[WorkspaceKey]
export const methodLabels:Record<PaymentMethod['kind'],string>={cash:'เงินสด',bank:'โอนเงิน',debit:'บัตรเดบิต',credit:'บัตรเครดิต',paylater:'ผ่อน / PayLater',other:'อื่น ๆ'}
const normalize=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase('th-TH')
function unique(values:string[],message:string){if(new Set(values).size!==values.length)throw new Error(message)}
export function validateMasters(data: Workspace) {
  unique(data.trips.items.map(t=>t.id),'รหัสทริปซ้ำ')
  const cats=data.categories.items
  unique(cats.map(c=>c.id),'รหัสหมวดหมู่ซ้ำ')
  unique(cats.map(c=>c.type+':'+normalize(c.name)),'ชื่อหมวดหมู่ซ้ำ')
  for(const cat of cats){
    unique(cat.children.map(c=>c.id),'รหัสหมวดหมู่ย่อยซ้ำ')
    unique(cat.children.map(c=>normalize(c.name)),'ชื่อหมวดหมู่ย่อยซ้ำ')
  }
  for(const role of ['salary','extra','credit','other'] as const){
    const matches=cats.filter(c=>c.purpose===role&&!c.archived)
    if(matches.length!==1 || matches[0].type!==(role==='salary'||role==='extra'?'income':'expense'))throw new Error('ต้องคงหมวดหลักสำหรับการคำนวณ: '+role)
  }
  const activeIncome=(id:string)=>cats.some(c=>c.id===id&&c.type==='income'&&!c.archived)
  const activeExpense=(id:string)=>cats.some(c=>c.id===id&&c.type==='expense'&&!c.archived)
  const finance=data.finance
  if(!activeIncome(finance.salaryCategoryId)||!activeIncome(finance.extraCategoryId)||finance.additions.some(a=>!activeIncome(a.categoryId)))throw new Error('หมวดรายรับที่ใช้งานอยู่ในแผนไม่สามารถเก็บถาวรได้')
  if(Object.keys(finance.categoryBudgets).some(id=>!activeExpense(id)))throw new Error('กรุณานำงบของหมวดนี้ออกก่อนเก็บถาวร')
  unique(finance.additions.map(a=>a.id),'รหัสรายได้เพิ่มเติมซ้ำ')
  unique(data.methods.items.map(m=>m.id),'รหัสวิธีชำระซ้ำ')
  unique(data.methods.items.map(m=>normalize(m.name)),'ชื่อวิธีชำระซ้ำ')
}
export function parseWorkspace(raw: Record<WorkspaceKey, unknown>):Workspace {
  const data={profile:profileSchema.parse(raw.profile),categories:categoriesSchema.parse(raw.categories),methods:methodsSchema.parse(raw.methods),trips:tripsSchema.parse(raw.trips),preferences:preferencesSchema.parse(raw.preferences),finance:financeSchema.parse(raw.finance)}
  validateMasters(data)
  return data
}
export function seedWorkspace(monthValue=currentMonth()):Workspace {
  const metadata={schemaVersion:1 as const,revision:1}
  const category=(id:string,label:string,type:Category['type'],icon:string,color:string,sortOrder:number,purpose?:Category['purpose']):Category=>({id,name:label,type,icon,color,sortOrder,archived:false,children:[],...(purpose?{purpose}:{})})
  return parseWorkspace({
    profile:{...metadata,displayName:'เจ้าของบัญชี'},
    categories:{...metadata,items:[
      category('salary','เงินเดือน','income','💰','#10b981',0,'salary'),
      category('extra','รายได้อื่น','income','💼','#10b981',1,'extra'),
      category('food','อาหาร','expense','🍽️','#f59e0b',0),
      category('travel','เดินทาง','expense','🚆','#6366f1',1),
      category('home','ที่อยู่อาศัย','expense','🏠','#8b5cf6',2),
      category('health','สุขภาพ','expense','🩺','#10b981',3),
      category('shopping','ช้อปปิ้ง','expense','🛍️','#f43f5e',4),
      category('subscription','บริการสมาชิก','expense','🔄','#0ea5e9',5),
      category('fun','ความบันเทิง','expense','🎬','#8b5cf6',6),
      category('credit','บัตรเครดิต','expense','💳','#6366f1',7,'credit'),
      category('other','อื่น ๆ','expense','📦','#64748b',8,'other'),
    ]},
    methods:{...metadata,items:[{id:'cash',name:'เงินสด',kind:'cash',provider:'',color:'#10b981',sortOrder:0,archived:false},{id:'bank',name:'โอนเงิน',kind:'bank',provider:'',color:'#6366f1',sortOrder:1,archived:false}]},
    trips:{...metadata,items:[]},
    preferences:{...metadata,locale:'th-TH',currency:'THB',timezone:'Asia/Bangkok',forecastMonths:12},
    finance:{...metadata,effectiveMonth:monthValue,salaryMinor:0,salaryDay:1,salaryCategoryId:'salary',extraMinor:0,extraDay:1,extraCategoryId:'extra',additions:[],livingMinor:0,otherMinor:0,targetMinor:0,categoryBudgets:{},openingCashMinor:null,openingMonth:monthValue},
  })
}
export function validateChange(data:Workspace,change:Change):Workspace {
  const next=parseWorkspace({...data,[change.key]:change.value})
  if(change.value.revision!==data[change.key].revision)throw new Error('ข้อมูลถูกเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่')
  if(change.key==='categories'){
    for(const previous of data.categories.items){
      const item=next.categories.items.find(c=>c.id===previous.id)
      if(!item||item.type!==previous.type||item.purpose!==previous.purpose||previous.children.some(c=>!item.children.some(n=>n.id===c.id)))throw new Error('ห้ามลบหรือเปลี่ยนประเภทหมวดเดิม ให้ใช้เก็บถาวร')
    }
  }
  if(change.key==='trips'&&data.trips.items.some(t=>!next.trips.items.some(n=>n.id===t.id)))throw Error('ห้ามลบทริป ให้ใช้เก็บถาวร')
  if(change.key==='methods'){
    for(const previous of data.methods.items){
      const item=next.methods.items.find(m=>m.id===previous.id)
      if(!item||item.kind!==previous.kind)throw new Error('ห้ามลบหรือเปลี่ยนประเภทวิธีชำระเดิม ให้ใช้เก็บถาวร')
    }
  }
  if(change.key==='finance'&&next.finance.effectiveMonth<data.finance.effectiveMonth)throw new Error('เดือนที่มีผลต้องไม่ย้อนหลังจากค่าปัจจุบัน')
  return next
}
