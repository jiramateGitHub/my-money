# My Money — SYSTEM DESIGN

Version: 1.0 (design baseline) | Reference: prototype.html v0.6 | Updated: 2026-12-09  
Status: Approved product scope, implementation not started | th-TH · THB · Asia/Bangkok

เอกสารหลักไฟล์เดียวสำหรับพัฒนาระบบจริง ใช้ Prototype v0.6 เป็น reference ของ UX/UI และ functional behavior ไม่ยกโค้ด HTML ทั้งหมดมาใช้โดยตรง

**MANDATORY: Personal first, simple, fast, complete.** เป้าหมายคือเว็บใช้คนเดียวที่ใช้งานได้จริงครบ Prototype ไม่ใช่ Enterprise Application. ทุก Phase ต้องส่งมอบฟีเจอร์ที่ใช้งานได้ ไม่สร้าง layer/abstraction/tooling เผื่ออนาคตโดยไม่มี requirement จริง ไม่ยืด Phase เพื่อให้ architecture สมบูรณ์แบบ ถ้าทางเลือกง่ายกว่าถูกต้อง ปลอดภัยและทดสอบได้ ให้เลือกทางนั้นทันที

## สารบัญ

1. [Project Overview](#1-project-overview)
2. [Scope & Requirements](#2-scope--requirements)
3. [Functional Specification](#3-functional-specification)
4. [Financial Business Rules](#4-financial-business-rules)
5. [Technology Stack](#5-technology-stack)
6. [System Architecture](#6-system-architecture)
7. [Firebase Database Design](#7-firebase-database-design)
8. [Authentication & Security](#8-authentication--security)
9. [Performance & Firebase Quota](#9-performance--firebase-quota)
10. [Application Structure](#10-application-structure)
11. [Design System & UX/UI](#11-design-system--uxui)
12. [Coding Standards](#12-coding-standards)
13. [Data Management](#13-data-management)
14. [Testing & Quality Assurance](#14-testing--quality-assurance)
15. [Deployment & Operations](#15-deployment--operations)
16. [Development Roadmap](#16-development-roadmap)

## 1. Project Overview

### 1.1 Background & objectives

My Money ใช้บันทึกรับจ่าย เข้าใจเงินที่ใช้จริง รู้ภาระที่ยังต้องจ่าย และคาดการณ์เงินเหลือในอนาคต จากคอมพิวเตอร์และมือถือ ไม่ใช่ระบบบัญชีธุรกิจหรือระบบกระทบยอดธนาคาร

### 1.2 Product principles

- ใช้คนเดียว สร้างบัญชีเจ้าของผ่าน Firebase Console ไม่มี Register/Roles
- ใช้ง่ายเป็นหลัก รายละเอียดขั้นสูงเปิดดูตามต้องการ
- เงินจริงและเงินคาดการณ์แยกกัน ไม่คิดซ้ำ ไม่สูญประวัติ
- Master/config ปรับผ่าน UI ได้ ไม่ hardcode หมวดหรือค่าการเงินของเจ้าของ
- Static web + managed Firebase เท่านั้น ไม่มี custom backend
- ใช้ Spark Plan; ไม่ upgrade billing โดยอัตโนมัติ
- พัฒนา vertical slice แบบเรียบง่าย และรักษาเอกสารนี้เป็น Single Source of Truth

### 1.3 Prototype reference

Prototype v0.6 ผ่าน 17 browser scenarios ที่ 1440, 390, 320px (51 checks) เป็น regression reference ไม่ใช่ผลทดสอบ Production. รักษา interaction, layout, financial intent; ตัด demo login/reset/loading simulator และวันที่จำลองออกในระบบจริง. ถ้า business behavior ขัดกัน ให้ยึดความถูกต้องตามข้อ 4 และบันทึกการตัดสินใจในไฟล์นี้ ไม่เปลี่ยนเงียบ ๆ

### 1.4 Terminology

| Term | Meaning |
|---|---|
| Transaction | รายการจริงหรือรอดำเนินการในสมุดรายการ |
| Plan | แผนรับ/จ่ายที่สร้างภาระตามกำหนด |
| Occurrence | รอบหนึ่งของแผน เช่น ค่าไฟเดือนนี้ |
| Statement | ใบแจ้งยอดหนึ่งรอบบัตร |
| Actual | settled ที่วันจริงไม่เกินวันนี้ |
| Cash flow | เงินเข้าออกจริง ไม่ใช่มูลค่าซื้อผ่านบัตร |
| Forecast | รายรับคาดการณ์ลบเงินออกคาดการณ์ ไม่ใช่ยอดบัญชีธนาคาร |

## 2. Scope & Requirements

### 2.1 In scope

Login/logout; Dashboard; Transactions; Planning; Reports; Settings ครบ v0.6; persistent Firestore data; master/config; CSV export; minimal import ข้อมูล Excel เดิม; JSON backup/restore; GitHub Pages deployment. Import/backup เป็นงาน Production ที่ตกลงไว้ ไม่สร้าง ETL หรือ backup service

### 2.2 Out of scope

Custom API, server runtime, SSR, Cloud Functions, multi-user/roles, double-entry accounting, bank sync, investment, AI, OCR, multi-currency, background jobs, push notification, native app, offline-first editing, generic plugin system, analytics platform. ไม่สร้างบัญชีธนาคารหลายบัญชีหรือระบบ reconciliation รายบัญชีเพิ่มเติม

### 2.3 Requirements & acceptance

| ID | Requirement | Acceptance |
|---|---|---|
| FR-01 | Owner authentication | unauthenticated/UID อื่นเข้าข้อมูลไม่ได้ |
| FR-02 | Ledger CRUD + filters + repeat | บันทึกและเปิดได้หลัง refresh |
| FR-03 | Plans, installments, card reconciliation | จ่ายเต็ม/บางส่วน แก้ย้อนหลัง ไม่ซ้ำ |
| FR-04 | Forecast/simulation | เปลี่ยนแผนแล้วคำนวณใหม่; simulation ไม่ write |
| FR-05 | Reports/export | cash totals ตรงกันเมื่อช่วงเวลาเดียวกัน |
| FR-06 | Config/master/import/backup | ปรับได้โดยไม่แก้ source |
| NFR-01 | Responsive | 320/390/768/1024/1440px ไม่ overflow ทั้งหน้า |
| NFR-02 | Performance | โหลดเฉพาะข้อมูลจำเป็น; cache reuse |
| NFR-03 | Reliability | error/retry ชัดเจน; ไม่แสดงสำเร็จก่อน commit |
| NFR-04 | Maintainable | strict TS, pure financial logic, targeted tests |
| NFR-05 | Free tier | normal use อยู่ใน Spark; วัด quota จริง |

รองรับ Chrome/Edge/Firefox/Safari รุ่นปัจจุบัน, desktop/mobile, keyboard/touch, ภาษาไทย ปี ค.ศ. ไม่ใส่ข้อมูลจริงใน source/bundle

## 3. Functional Specification

### 3.1 Authentication

Email/password login, logout, password reset ผ่าน Firebase, auth loading state, protected routes, browser session persistence เป็น default. ไม่มี register/social login; ไม่เก็บ credential เอง

### 3.2 Dashboard

- ยอดหลักใช้เงินที่ยังใช้ได้เมื่อทราบฐานเงินสด หากไม่ทราบให้ระบุว่าเป็นประมาณการสิ้นเดือนซึ่งรวมรายรับที่ยังไม่ได้รับ คำเตือนติดลบอิงยอดที่แสดง แยกเงินออกจริงจากภาระที่ยังต้องจ่าย แสดงยอดเกินงบรวมและเกินกำหนดเมื่อมี และเปิดรายการรอชำระที่เลือกได้โดยไม่เริ่มชำระอัตโนมัติ

- เดือนปัจจุบัน; เงินเหลือสิ้นเดือนตามคาดการณ์และเป้าหมายเงินเหลือขั้นต่ำ
- รายรับจริง, เงินออกจริง, ยอดยังต้องจ่าย, เกินกำหนด
- รายการที่ต้องจัดการ, กำหนดผ่อนครบ, quick add รับ/จ่าย
- Forecast 6/12 เดือน เลือกดูรายละเอียดเดือน, รายการล่าสุดของเดือนปัจจุบัน
- ลิงก์ไป Planning/Transactions; แยก actual จาก forecast ชัดเจน

### 3.3 Transactions

- รายการและปฏิทินใช้เครื่องหมายบวก/ลบตามเงินสดจริง ยอดรอรับ รอจ่าย ซื้อผ่านบัตร และซื้อแบบผ่อนใช้ยอดกลางพร้อมสถานะ เมื่อกรองให้แสดงขอบเขตยอดสรุปและจำนวนรายการ มือถือเปิดช่วงเวลาลัดจากค้นหาและกรอง แท็บรองรับลูกศรซ้าย/ขวา Home และ End และกด Escape เพื่อปิดเมนูแถวแล้วคืนโฟกัส

- แท็บรายการทั้งหมดสลับรายการ / ปฏิทินได้ จำมุมมองในเครื่องแยกตามผู้ใช้ และเปิดปฏิทินจาก Dashboard ผ่าน `/transactions?view=calendar` ได้ ใช้รายการหลังกรองก่อนแบ่งหน้า จัดกลุ่มตามวันที่เดิมแล้วคำนวณด้วย `cashTotals` รายวัน เงินเข้ารวมเงินกู้ รายรับจริงไม่รวมเงินกู้ ยอดรอรับ/จ่ายและยอดซื้อผ่านบัตรหรือผ่อนแสดงแยก ไม่รวมแผนซ้ำกับรายการชำระจริง ยอดสรุปด้านบนและ CSV ยังคงครอบคลุมทั้งช่วงที่กรอง การเลือกวันเปลี่ยนเฉพาะรายละเอียด ไม่เพิ่มการอ่านหรือเขียน Firestore

- ฟอร์มรายการเก็บร่างไว้ในหน่วยความจำระหว่างเปิดฟอร์ม สลับโหมดผ่อนและถอนเงินผ่อนใช้ยอดและข้อมูลรายการร่วมกัน แต่จำเงื่อนไขแต่ละโหมดแยกกัน รายรับหลายเดือนจำยอดรายเดือนเมื่อกลับไปครั้งเดียว Pay Later ใช้ยอดบิลแยกจากยอดซื้อและย้อนกลับได้ ยืนยันก่อนทิ้งข้อมูลที่แก้ไขหรือสลิปที่ยังตรวจไม่เสร็จ เมื่อบันทึกสำเร็จจะปิดฟอร์มและล้างร่าง โดยไม่เก็บรูปหรือร่างลงเครื่อง
- รายรับทั่วไปหลายเดือน เลือกช่วง 1–12 เดือน ค่าเริ่มต้น ม.ค. ถึงเดือนของรายการ กรอกวันรับหรือสิ้นเดือน ปรับวันให้ไม่เกินสิ้นเดือน แก้วันที่ ยอด สถานะ และข้ามเดือนได้ วางยอดจากตารางตามลำดับเดือนที่เลือก วันที่อนาคตเป็นรอรับเสมอ
- เลือกแทนเงินเดือนหรือรายได้ประจำอื่นในฟอร์มก่อนบันทึก เก็บ `replacesIncome?: 'salary' | 'extra'` และ `planningRelevant=true` ทั้งรอรับและรับแล้ว งดสร้างประมาณการเฉพาะบทบาทและเดือนนั้น ใช้ยอดรายการเต็มแม้ต่างจากแผน ลบแล้วกลับไปใช้แผนเดิม รายรับเพิ่มเติมและข้อมูลเดิมที่ไม่มีค่านี้ไม่ถูกจับคู่อัตโนมัติ
- รายการแทนประมาณการแก้ได้ภายในเดือนเดิม รับเต็มยอดผ่าน Planning หรือแก้ยอดในบัญชีรับจ่ายก่อนรับ ตรวจซ้ำจากหมวดและเดือน (เงินเดือนทุกชื่อ รายรับอื่นเทียบชื่อ) ก่อนบันทึกทั้งชุดใน Firestore transaction เดียว ตรวจ revision ของข้อมูลหลักและ adjustment อีกครั้ง ใช้ ID ตามบทบาทและเดือนพร้อมลำดับหลังการลบเพื่อกันสองหน้าต่างแทนแผนเดียวกันพร้อมกัน รายรับทั่วไปที่เพิ่มแยกพร้อมกันไม่มีการล็อกข้ามหน้าต่าง

- CRUD รายรับ/รายจ่าย, จำนวนเงิน, วันที่, ชื่อ, หมวด/หมวดย่อย, วิธีชำระ, สถานะ, หมายเหตุ
- วันปัจจุบันและ settled เป็น default; วันที่อนาคตเป็น pending; ซื้อบัตรต้องเลือกบัตร
- Search/filter ประเภท/สถานะ/หมวด/ช่วงเวลา; preset เดือนนี้/เดือนก่อน/custom, reset; คำนวณผลจากข้อมูลช่วงที่โหลดครบ
- Quick Repeat สูงสุด 12 รายการต่อประเภทจาก actual history ที่ไม่ผูกแผน/ไม่ใช่เงินกู้และ master ยังใช้ได้; กรอกเดิมโดยไม่ copy ID/link/note หรือ save ทันที
- Smart Category Suggestion normalize ชื่อ ตัวพิมพ์/Unicode/ช่องว่าง; ผู้ใช้ยืนยัน ไม่ auto overwrite
- Plan matching เสนอจากชื่อ/หมวด/ยอด/ช่วงเวลา; เลือกยืนยันเอง; บิลประมาณการเลือกปรับยอดจริงหรือจ่ายบางส่วน
- Edit/delete linked transaction คำนวณ outstanding/report ใหม่ ไม่สร้างรายการซ้ำ

### 3.4 Planning

| View | Behavior |
|---|---|
| กำหนดจ่าย | เลือกเดือน; ยอดกำหนด/จ่ายแล้ว/ยังต้องจ่าย; เกินกำหนดก่อน; สรุปตามประเภท; paid group พับได้ |
| แผนทั้งหมด | recurring/once/installment; filter ประเภท/สถานะ; next due, remaining, progress |
| ใบแจ้งยอดบัตร | แยกตามบัตร; estimate ก่อนยืนยัน; statement CRUD/reconciliation; เลือกงวดที่รวม |

รองรับ recurring, one-time, debt/installment; 0%, fixed payment, flat rate, reducing balance, custom schedule; down payment, prior paid count, สูงสุด 60 งวดตาม Prototype. Full/partial payment, link existing or create one, reschedule cash preparation โดยไม่เปลี่ยน contractual due, finalize estimated bill, pause/cancel ตาม effective date. Simulation เปรียบเทียบก่อน/หลัง จำนวนเดือนติดลบ/ต่ำกว่าเป้า; save plan เมื่อผู้ใช้ยืนยันเท่านั้น

ส่วนรายรับจริงย้อนหลังเลือกปี ค.ศ. และโหลดบัญชีรับจ่ายของเดือนที่ผ่านมาตามเวลาประเทศไทยเมื่อเปิดดู ใช้ยอดรับแล้วไม่รวมเงินกู้ได้แม้ไม่มีประวัติตั้งค่าเดือนนั้น ส่วนประมาณการเริ่มจากเดือนปัจจุบันและรวมยอดรับแล้วกับรายรับที่ยังคาดว่าจะได้รับ

### 3.5 Reports

Cash summary, pending แยก, expense by category ไม่ double count บัตร, monthly cash flow, month comparison เมื่อมีข้อมูล, รายละเอียด principal/interest/fee/recurring/planned vs actual พับได้. เลือกรายเดือน ทั้งปีตามปี ค.ศ. (1 ม.ค.–31 ธ.ค. ตามเวลาไทย) หรือกำหนดช่วงเอง CSV export ตามช่วงที่เลือก

### 3.6 Settings

Category/subcategory, icon/color/order/archive; payment methods/cards (provider, limit optional, cycle/pay day); income assumptions, one-time expected income; living/category budgets, single minimum remaining target, optional opening cash; import/backup/restore อยู่ Settings ไม่เพิ่มเมนู

## 4. Financial Business Rules

### 4.1 Money & dates

เงินเก็บ integer satang (1230.50 บาท = 123050), safe integer, transaction amount > 0; fee/down ฯลฯ เป็น 0 ได้; null คือไม่ทราบ. Parse decimal string เข้มงวด ไม่สะสม floating point; เศษสตางค์อยู่ท้ายงวด. Interest rate เก็บ percent × 10000 เป็น integer. Dates YYYY-MM-DD, month YYYY-MM, วันนี้จาก Asia/Bangkok; inject clock ใน tests; audit fields เป็น server Timestamp. Clamp วันสิ้นเดือนจาก anchor เดิม ไม่ drift หลัง ก.พ. ไม่ใช้ demoToday หรือ ID หมวดตัวอย่างใน production

### 4.2 Cash semantics & pending

```text
actual = non-deleted, settled, date <= today
actualEarned = sum(actual income excluding loanProceeds)
cashIn = sum(all actual income)
cashOut = sum(actual expense excluding cardPurchase)
cashNet = cashIn - cashOut
```

เงินกู้เป็น financing ไม่ใช่รายได้หาได้; ซื้อบัตรนับ consumption วันที่ซื้อ แต่ cashOut ตอนจ่ายบัตร. Pending ไม่ใช่ actual; pending ที่ไม่มี link สร้าง virtual occurrence หนึ่งรายการ; ที่ผูกแผนใช้ occurrence เดิม. เปลี่ยน settled/delete แล้วเอา pending เดิมออก. เสนอ match pending income กับ assumptions หากอาจซ้ำ; ห้ามจับคู่เอง

### 4.3 Occurrence & settlement

Stable key: recurring planId:originalDate; installment planId:ordinal (1-based); once planId; income role:month; statement cardId:billingMonth; pending pending:transactionId. ไม่เปลี่ยน key เมื่อ reschedule. Prior paid installments เป็น historical ไม่สร้าง cash history ปลอม

```text
amount = adjustedAmount ?? originalAmount
paid = historical ? amount : valid linked actual payments + cardAllocated
remaining = max(0, amount - paid)
cashRemaining = cancelled or coveredByStatement ? 0 : remaining
overdue = originalDue < today and cashRemaining > 0 and expense
```

Full/partial: validate remaining; fixed plan ห้าม overpay; estimated bill finalize เก็บ originalAmount และ actual amount; partial ไม่เปลี่ยนยอดเต็ม. เลือก link เดิมหรือสร้าง transaction เดียว; pending ที่ถูกแทนที่ปิด/soft delete atomic. Card components จัดสรรตามลำดับที่ยืนยัน, แล้ว fees, purchases, opening balance; ไม่จ่าย covered occurrence แยกซ้ำ

### 4.4 Recurring & installments

Recurring generate ใน memory จาก start/interval/end/status effective date, ไม่เขียนงวดล่วงหน้าทุกเดือน. เก็บ adjustment เฉพาะเมื่อเปลี่ยนจริงหรือ preserve history. แผนที่มีการจ่าย/cover แล้วล็อก ID, ordinal, original due, category/method ของงวด; แก้อนาคตโดยแบ่ง effective plan หรือเก็บ original snapshot

Zero: principal หลัง down / count; fixed: ยอดงวดที่ทราบ, principal null ได้; flat: ดอกเบี้ยบนต้นเดิมตามระยะ; reducing: คำนวณบนต้นคงเหลือและแปลง rate ตาม period; custom: date เรียงลำดับ, principal+interest+fee=amount เมื่อทราบส่วนแยก. ใช้ตารางจริงเมื่อมี; แสดง estimated/confirmed. ไม่ตีความส่วนที่ไม่ทราบเป็นดอกเบี้ยทั้งหมด

### 4.5 Credit card

- Cut date inclusive; ซื้อหลัง cut เข้ารอบเดือนถัดไป. payment day <= cut day จ่ายเดือนถัดจากเดือนตัดรอบ; clamp ปลายเดือน
- Persist cardId, billingMonth (เดือนตัดรอบ), cardDue ณ วันที่ซื้อ; config ใหม่ไม่ย้ายรอบเก่า
- กลุ่มซื้อ cardId+billingMonth สร้าง provisional statement ใน memory หากไม่มี confirmed statement; แผนบนบัตรแยกจน confirm coverage, ไม่รวมยอดเดียวกันซ้ำ
- Confirm statement = covered occurrence amounts + other purchases (รวมยอดซื้อที่บันทึกแล้ว) + fees + opening balance. Purchases >= recorded purchases. covered ID ห้ามซ้ำข้ามใบ
- ถ้ายกยอดจากใบเดิม ระบุ sourceStatementId+amount, ลด outstanding ของใบเดิมตามยอดโอนโดยไม่สร้าง cash payment ปลอม; external opening ระบุแยก; ไม่บวก rollover ซ้ำ
- Minimum payment เป็น reference ไม่ถือว่าจ่ายครบ; payment ลด outstanding ตามจริง
- แก้/ลบยอดซื้อในรอบยืนยันแล้วแจ้งให้ตรวจใบแจ้งยอด; ไม่แก้ statement จริงเงียบ ๆ; block purchases เกินยอดยืนยัน. เตือนถ้าอาจซ้ำกับแผนบนบัตร

### 4.6 Budget & Forecast

Living budget คือเงินสด/โอน/เดบิตทั่วไป ไม่รวมแผนแยก. Category limits sum <= living; คำนวณงบเหลือต่อหมวดจาก actual+pending ordinary; ส่วนไม่กำหนดหมวดหักจาก living remainder, clamp >=0. แผน/statement ไม่หักจาก living ซ้ำ

```text
forecastIncome = actualEarned + outstanding expected income
forecastOut = actual cashOut + outstanding scheduled cash + remaining living budget
forecastRemaining = forecastIncome - forecastOut
runningCash = optionalOpeningCash + cumulative(forecastRemaining + financing)
```

Overdue unpaid carry ไปเดือนปัจจุบันตาม effective due; ไม่ carry income assumption เก่าที่ไม่ยืนยันอัตโนมัติ ยกเว้น pending ที่ผู้ใช้บันทึก. เป้าหมายเดียว. Simulation เพิ่มงวดและดาวน์ใน memory ไม่ write. Milestones ใช้ชุด occurrence เดียวกัน

### 4.7 Reports, edit & delete

Consumption แยกจาก cash flow. เงินต้นหนี้ไม่ใช่ consumption; ดอกเบี้ย/ค่าธรรมเนียมที่ทราบแยก, unknown แสดงแยก; ยอดซื้อที่ไม่ได้บันทึกใน statement รับรู้ตามยอดที่จ่ายและจัดสรรได้ ไม่บวกยอดซื้อที่บันทึกไว้ซ้ำ. Allocation ใช้ cumulative rounding ตาม date+createdAt+ID deterministic. Soft delete transaction; archive master รักษา ID/ชื่อ; cancel/pause plan รักษาประวัติ. ลบ linked payment ต้อง reopen balance; finalized estimate คงยอดจริงจนผู้ใช้เลือกปรับกลับ. Statement มี payment/rollover ห้ามลบหรือแก้ให้ reference ผิด

### 4.8 Regression examples

| Input | Expected |
|---|---|
| estimated bill 1150, actual 1230, finalize | paid 1230, remaining 0 |
| bill 1150, partial 300 | remaining 850, cashOut 300 |
| card purchase 3300, confirm 3300, pay 3300 | forecast 3300, consumption 3300, cashOut ตอนจ่าย 3300 ไม่ใช่ 6600 |
| rollover unpaid 1000 to next statement | aggregate outstanding เพิ่ม 0 |
| pending 500 -> settled | pending -500, actual +500, ไม่ซ้ำ |
| loan proceeds 10000 | cashIn +10000, actualEarned +0 |
| split 100/3 | 33.33, 33.33, 33.34 |
| anchor 31 Jan | 28/29 Feb, 31 Mar |

Prototype fixture ณ 2026-06-26: actualEarned 43,950 บาท, cashOut 20,814.50 บาท, forecastRemaining 12,484 บาท; ใช้ทดสอบ parity ด้วยข้อมูลสมมติเดิม ไม่ใช่เงินจริง. เพิ่ม rollover/date/concurrency fixtures แยก

## 5. Technology Stack

### 5.1 Selected stack

| Layer | Choice |
|---|---|
| Language | TypeScript strict |
| Frontend | React + Vite react-ts |
| Routing | React Router HashRouter |
| CSS | Tailwind CSS v4 Vite plugin + CSS variables |
| Font | Google Noto Sans Thai via Fontsource variable package (self-host) |
| Server state | TanStack Query |
| UI state | React hooks/context |
| Database | Cloud Firestore Standard Edition |
| Auth | Firebase email/password |
| Data validation | Zod |
| Icon | lucide-react |
| Tests | Vitest + Playwright |
| Tooling | npm, template ESLint, Git, GitHub Actions |
| Hosting | GitHub Pages |

React/Vite เหมาะกับ SPA ไม่มี Server. เลือก Node.js 24 LTS เป็น baseline; Vite docs ระบุ minimum 20.19+/22.12+ ณ วันตรวจสอบ. ติดตั้ง stable packages ครั้งแรกแล้ว commit package-lock.json; CI npm ci. ไม่เพิ่ม Redux, Next.js, ORM, DI container, generic UI framework, chart/date/form library จนมีเหตุผล. ใช้ SVG/HTML controls ก่อน. XLSX parser/Firebase CLI ติดตั้งเมื่อถึง phase ที่ใช้

### 5.2 Boundaries

Firebase imports ใน lib/firebase และ feature repositories; Query hooks ใน feature; validation ที่ boundaries. Tailwind utilities สำหรับ layout, tokens/custom styles สำหรับ shared UI. ไม่สร้าง framework ภายในโปรเจค

## 6. System Architecture

### 6.1 Overview

```text
Git push -> GitHub Actions -> Vite dist -> GitHub Pages
                                             |
                                        React SPA
                                             |
                     UI -> feature hooks -> pure finance logic
                               |
                         repositories / validation
                               |
                        Firebase modular SDK
                          /             \\
                   Firebase Auth     Cloud Firestore
```

### 6.2 Data flow & responsibilities

UI แสดง view model และ intent; hooks คุม query/mutation; pure functions คำนวณ; repository typed functions เรียก SDK; Zod parse unknown. Read หลัง auth ready, cache lookup, query, validate, derive. Write validate, check preconditions, atomic commit เมื่อจำเป็น, await acknowledgement, update cache เฉพาะ scope. Error ชัดเจน permission/network/quota/validation/conflict; ไม่ log financial payload. No custom backend or API routes

### 6.3 Concurrent changes & offline

คนเดียวอาจเปิดหลายเครื่อง/tab. ป้องกัน stale writes ด้วย revision/transaction guard ที่เอกสารเกี่ยวข้อง; stable mutation IDs และ disable double submit. Offline ให้แสดง stale/read-only และ retry เมื่อ online ไม่ทำ offline sync engine. Local config ใช้ .env.local, CI variables; ไม่ใช้ admin SDK หรือ service account

## 7. Firebase Database Design

### 7.1 Collection structure

```text
users/{uid}                         profile
  masters/categories                small singleton
  masters/paymentMethods            small singleton (incl. cards)
  masters/trips                     small singleton (optional expense grouping)
  configs/preferences               small singleton
  configs/finance                   current/default assumptions
  monthlyConfigs/{YYYY-MM}          optional history/overrides
  transactions/{id}                 canonical ledger
  plans/{id}                        recurring/once/installment
  statements/{cardId:billingMonth}   confirmed statement
  adjustments/{occurrenceId}         sparse overrides/guards
  paylaterBills/{methodId:YYYY-MM}   monthly Pay Later obligation
  scenarios/{id}                     isolated what-if scenarios
```

One DB, owner path; master/config รวมกลุ่มเล็กเพื่อลด reads; one doc per transaction/plan/statement; embed schedule <=60 rows. ไม่เก็บทุก transaction ใน doc เดียว. Occurrences, provisional statements, forecast, summaries derived ใน browser. ไม่มี payments collection ซ้ำ transaction. Max Firestore document 1 MiB; target master/config <64 KiB, plan <128 KiB. Split only when measured

### 7.2 Common fields

| Field | Contract |
|---|---|
| id | document ID, auto-ID/UUID; stable deterministic for statements/adjustments |
| schemaVersion | integer 1 |
| createdAt / updatedAt | server Timestamp |
| revision | monotonic int for contested writes |
| deletedAt | Timestamp or null for transactions |
| date / month | ISO date/month |
| amountMinor / *Minor | integer satang, null only unknown |
| references | stable string IDs; no PII in IDs |

Read ID from path; serialize only fields needed. Validate every query field present, even null. No slash in deterministic keys. Audit fields omitted from examples below but required for writes

### 7.3 Master & config schema

| Document | Fields |
|---|---|
| users/{uid} | displayName, schemaVersion, audit fields |
| masters/categories | items [{id,name,type:income/expense,purpose?:salary/extra/credit/other,icon,color,sortOrder,archived,children:[{id,name,sortOrder,archived}]}] |
| masters/paymentMethods | items [{id,name,kind:cash/bank/debit/credit/paylater/other,provider,color,sortOrder,archived,card?:{limitMinor,cutDay,payDay},paylater?:{dueDay}}] |
| masters/trips | schemaVersion, revision, items [{id,name,startDate:null/ISO date,archived}] (max 500, stable ID, repeated names allowed) |
| configs/preferences | locale,currency,timezone,forecastMonths:6/12 |
| configs/finance | effectiveMonth,salaryMinor,salaryDay,salaryCategoryId,extraMinor,extraDay,extraCategoryId,additions:[{id,date,name,amountMinor,categoryId}],livingMinor,otherMinor,targetMinor,categoryBudgets:map,openingCashMinor,openingMonth |
| monthlyConfigs/{month} | finance snapshot/override with month, schemaVersion, audit |

Semantic roles map to IDs configurable; do not rely on fixed seed names. Archive referenced master instead of delete; choose replacement for required role. Card day 1..31, limit optional; no card number/CVV. Finance config effective from selected month; preserve earlier assumptions through snapshots when changing, not materialize every future month. Unknown historic assumptions remain unknown, not silently default to new values

### 7.4 Transaction schema

```ts
type Transaction = {
  id: string
  schemaVersion: 1
  date: string
  month: string
  title: string
  type: 'income' | 'expense'
  amountMinor: number
  status: 'settled' | 'pending'
  categoryId: string
  subcategoryId: string | null
  paymentMethodId: string | null
  treatment: 'ordinary' | 'cardPurchase' | 'loanProceeds'
  cardId: string | null
  billingMonth: string | null
  cardDue: string | null
  occurrenceId: string | null
  planId: string | null
  statementId: string | null
  tripId?: string | null // optional, expense only; references masters/trips
  planningRelevant: boolean
  note: string
  importKey: string | null
  deletedAt: Timestamp | null
  createdAt: Timestamp
  updatedAt: Timestamp
  revision: number
}
```

month derive date; planningRelevant = not deleted and (pending or occurrenceId exists or cardPurchase). planId/statementId reference linked payment; cardPurchase uses cardId/billingMonth. One occurrence per payment transaction, split if needed; no duplicate payment records. Example: date 2026-12-09, month 2026-12, title กาแฟ, type expense, amountMinor 6500, status settled, treatment ordinary, categoryId food, planningRelevant false; non-applicable fields null

### 7.5 Plan schema

```ts
type Plan = {
  id: string
  schemaVersion: 1
  kind: 'recurring' | 'installment' | 'once'
  name: string
  categoryId: string
  subcategoryId: string | null
  methodId: string | null
  provider: string
  note: string
  status: 'active' | 'paused' | 'complete' | 'cancelled'
  inactiveFrom: string | null
  terms: RecurringTerms | OnceTerms | InstallmentTerms
  createdAt: Timestamp
  updatedAt: Timestamp
  revision: number
}
type RecurringTerms = {
  startDate: string; endDate: string | null; intervalMonths: number
  amountMinor: number; estimated: boolean
}
type OnceTerms = { dueDate: string; amountMinor: number; estimated: boolean }
type InstallmentTerms = {
  debtType: string
  mode: 'zero' | 'fixed' | 'flat' | 'reducing' | 'custom'
  principalMinor: number | null; downMinor: number
  rateScaled: number | null; ratePeriod: 'year' | 'month' | null
  explicitFeeMinor: number | null
  priorPaidCount: number
  confidence: 'confirmed' | 'estimated'
  rows: Array<{
    ordinal: number; dueDate: string; amountMinor: number
    principalMinor: number | null; interestMinor: number | null; feeMinor: number | null
  }>
}
```

Use discriminated union (kind matches terms). card resolved from methodId. Preserve covered schedule snapshot in statement. Income/other config generates virtual recurring by role/month; no monthly plan writes. Recurring example: startDate 2026-12-31, intervalMonths 1, amountMinor 69000, endDate null, estimated false

### 7.6 Statement & adjustment schema

```ts
type Statement = {
  id: string
  schemaVersion: 1
  cardId: string
  billingMonth: string
  dueDate: string
  purchasesMinor: number
  feesMinor: number
  openingBalanceMinor: number
  carriedFrom: Array<{statementId: string; amountMinor: number}>
  minimumMinor: number | null
  plannedPaymentMinor: number | null
  covered: Array<{occurrenceId: string; amountMinor: number}>
  note: string
  createdAt: Timestamp
  updatedAt: Timestamp
  revision: number
}
type OccurrenceAdjustment = {
  occurrenceId: string
  ownerId: string | null
  originalDueDate: string
  originalAmountMinor: number
  amountMinor: number | null
  rescheduledDate: string | null
  finalized: boolean
  cancelled: boolean
  schemaVersion: 1
  createdAt: Timestamp
  updatedAt: Timestamp
  revision: number
}
```

Statement key cardId:billingMonth. OpeningBalance includes carriedFrom + external opening; carriedFrom attribution only, not added again. Derive reverse rollover from statements; verify <= source remaining, no cycles. Planned/minimum not actual. Covered amounts snapshot; edit underlying terms only with explicit reconciliation. Adjustment key stable on reschedule. Card-cycle guard may use adjustment key card-guard:cardId:billingMonth with ownerId=cardId, originalDueDate=cardDue, originalAmountMinor=0, no financial override; exclude guard keys from occurrence calculation

### 7.7 Access patterns & indexes

| Query | Filter/order | Strategy |
|---|---|---|
| Bootstrap | profile + 3 masters + 2 configs | 6 direct reads (Trip Master adds one) |
| Month transactions | deletedAt null, month M, date desc | cache per month, cursor 100–200 |
| Custom range/reports | selected months + exact date client filter | reuse complete monthly caches |
| Planning inputs | planningRelevant true, document ID order | only linked/pending/card entries, cursor 200 |
| Plans/statements/adjustments | small collections, ID order | include unresolved history; cache |
| History suggestions | current/recent loaded actuals | optional previous month on demand |
| Backup | all owner collections, cursor | explicit action only |

Initial composite index transactions(deletedAt ASC,month ASC,date DESC), stable document ID tiebreak. Add only indexes required by actual queries. Exempt unqueried note/rows/items/covered/carriedFrom/categoryBudgets when appropriate. No offset, no per-row queries. Cursor until complete for totals, no silent truncation

### 7.8 Derived data & read trade-off

No summary documents/counters or generated future occurrence writes initially. Planning-specific history query includes related historical entries for outstanding/partial/card allocation; not ordinary full history. Merge by ID with monthly cache. This deliberately simple design grows with planning/card history, not constant reads; measure 1/3/5-year representative data. If normal-use budget exceeded, narrow scope with verified closed-period checkpoints or immutable closed-statement snapshots only then; edits/reopening invalidate checkpoint. Never cut history by arbitrary date and understate debt. No speculative optimization pipeline

### 7.9 Atomic writes & consistency

Ordinary transaction one set/update; soft delete update flags. Link/finalize/pay/confirm statement uses transaction for payment + adjustment + guard revision + close replaced pending where necessary. Validate covered IDs, recorded purchases, rollover and available remaining. Simple master/config changes update singleton; historical snapshot in same atomic change if needed. Import bounded batches with deterministic IDs

Web transaction reads document refs, not arbitrary query inside transaction. For cross-document sums, read guard revision, load related query outside transaction, then re-read guard in transaction and require unchanged revision before writes. Every mutation affecting that scope increments same guard atomically; use plan doc or sparse adjustment for occurrence, cycle guard for card purchases and statements before/after confirmation. Mutations touching two scopes update both guards. If conflict, refetch and retry explicitly, no stale aggregate reuse. This protects cooperating app clients, not malicious owner writes (see §8). No distributed lock service

### 7.10 Initialization & migration

Seed only editable default categories/methods/config with zero/null monetary values; no demo/real transactions. Create only missing docs idempotently after owner login. schemaVersion 1 on profile/data; explicit versioned migration with backup before, validate afterwards, retry safe. No migration framework in MVP

## 8. Authentication & Security

### 8.1 Allowed account access

Firebase Spark project; enable Email/Password, manually create each authorized account (test and real); Firestore Standard production mode. AuthProvider observes onAuthStateChanged; protected routes wait for ready; reject any UID not in the explicitly configured allowlist. Deployed Firestore Rules enforce the same UID allowlist independently. No public sign-up UI. Session default browser session; logout before switching accounts. Active account email is displayed in the protected header to reduce wrong-account imports. Each account retains its own users/{uid} subtree, master settings, data and backup; no cross-account access or shared records.

### 8.2 Minimal Firestore rules

Deploy these semantics using Rules v2: match /databases/{database}/documents, then match /users/{uid}/{document=**}; allow read/write only when request.auth is non-null, request.auth.uid equals uid, and uid is in the configured UID list. All other paths default deny. Recursive wildcard covers each allowed account root and descendants. Do not deploy test-mode or allow any authenticated user. No cross-document rule lookups, role checks or complex financial rule engine. Verify both allowed accounts can read/write only their own paths, cross-account and unlisted UID denial, anonymous denial and outside-path denial using Rules Playground and non-destructive live checks before importing actual data.

Business validation remains client-side with Zod; rules are authorization boundary, not React. An authorized owner bypassing app can write invalid data; accepted personal-use trade-off, mitigate via validation, backups and tests

### 8.3 Public configuration & sensitive data

Firebase web configuration is public client metadata, not admin credential. VITE_ values appear in bundle. Never place real passwords, service-account JSON, tokens, Excel, backups or actual finance data in repo/public/dist. HTTPS and authorized domains; key restrictions only if compatible with SDK, not replacement for rules. React escapes text, no untrusted HTML; CSV formula protection

Financial cache memory-only default (Firestore memory cache + QueryClient), no localStorage/IndexedDB persistence. Logout: cancel/ignore old queries, clear QueryClient and app state, sign out and full reload to discard SDK memory. Do not log financial payload. Browser session auth separate from financial cache

## 9. Performance & Firebase Quota

### 9.1 Spark limits & objectives

Official Standard free tier checked 2026-12-09: one free DB/project, 50,000 reads/day, 20,000 writes/day, 20,000 deletes/day, storage 1 GiB, outbound 10 GiB/month. Daily reset around midnight Pacific, not midnight Bangkok. Recheck official limits before release. Query cost counts documents, not just HTTP requests; empty queries minimum read; index reads, listener reconnect and rules lookups may add reads; batch does not reduce document writes

**Design target: ≤1,000 reads/day and ≤200 writes/day for normal personal use.** Target not measurement or hard cap. Exceptional import/backup separately. Never auto upgrade Spark

### 9.2 Loading & caching

- Auth ready -> small master/config + current month + planning context for Dashboard. Parallel independent reads; skeleton; no queries before auth
- One TanStack QueryClient; key includes UID and scope e.g. ['uid', uid, 'transactions', month], ['uid', uid, 'planningInputs']. Reuse across menus. Firestore one-shot getDocs/getDoc; no blanket onSnapshot/polling
- staleTime master/config 30m, monthly/planning 10m initial; gcTime 60m or session as measured. Turn off automatic refetch on window focus, mount and reconnect when unnecessary. Explicit refresh for cross-device and stale view, show last updated. Retry transient read at most once, never permission/quota/validation; mutation retry off
- Update cached documents after acknowledged mutation; invalidate only affected month(s), planning/master/config scopes. Do not refetch everything. If scope partial, mark stale; don't compute authoritative totals from partial results
- stable keys dedup concurrent same queries; overlapping different scopes can still cost duplicate reads first time. Merge ID locally, reuse complete scope; no false savings claims
- current month page 100–200; finish all needed pages for totals/search. Historical ranges load on demand, show progress/cancel. Suggestions use cached current/recent month; no query per keystroke
- Forecast 6/12 computed from loaded plans/pending/cards, no prefetch empty future transaction months. No N+1 by category/row/occurrence. Memoization only when needed

### 9.3 Example budget

| Activity | Estimated document reads/writes |
|---|---|
| Cold open | 5 bootstrap + 150 current tx + 250 planning tx + 40 other docs = 445 reads plus query overhead |
| Navigate 5 menus same session | 0 added if complete cache; historical report loads chosen month |
| Save ordinary | 1 write, no full list reload |
| Linked payment | ~2–6 writes incl guard, relevant validation reads |
| Previous-month report | ~150 reads when uncached |
| 10 ordinary + 3 linked saves | ~16–28 writes excluding retries |
| Import/backup | explicit exception, measure separately |

Two cold starts plus reports may exceed target; no guarantee. Measure before optimizing. Use actual document count/Network + Console Usage; planning history trade-off §7.8. Correct financial totals more important than artificial quota cutoffs

### 9.4 Frontend performance & quota recovery

Lazy route Reports/Settings/import; modular SDK; self-host Noto Sans Thai Thai/Latin variable woff2, font-display swap; no duplicate font CDN. Keep bundles small; no list virtualization unless measured. Usability target warm shell ~2s, cached navigation <300ms (not measured). Use browser Network/Performance and Firebase Console Usage; dev count approximate docs returned without payload logs. resource-exhausted -> clear message, no infinite retries, disable repeated write attempts; refresh after recovery, no billing change

## 10. Application Structure

### 10.1 Feature-based folders

```text
my-money/
  .github/workflows/deploy.yml
  public/                    # public assets only
  src/
    app/                     # router, providers, shell
    components/              # shared UI
    features/
      auth/
      dashboard/
      transactions/
      planning/
      reports/
      settings/
    lib/
      firebase.ts
      queryClient.ts
      money.ts
      dates.ts
      errors.ts
      finance/               # shared pure domain functions
    styles/index.css
    types/                   # only shared types when needed
    main.tsx
  tests/                     # e2e; unit colocated *.test.ts
  firestore.rules
  firestore.indexes.json
  firebase.json
  vite.config.ts
  package.json
  package-lock.json
  prototype.html
  SYSTEM_DESIGN.md
```

### 10.2 Organization

Create only folders actually used. Feature page/components/hooks/repository/schema when needed. Shared money/forecast across Dashboard/Planning/Reports in lib/finance. Routes /login, /, /transactions, /planning, /reports, /settings under HashRouter. Shared protected layout. No generic repository class, nested Clean Architecture layers, DI or circular barrels. Choose relative imports or one alias consistently

## 11. Design System & UX/UI

### 11.1 Tokens

Blue theme (2026-12-26). Shared CSS variables in `src/index.css` use primary #1561C9, dark #11458D, sidebar #102B50, text #142B49, canvas #F3F7FD, surface #FFFFFF, border #DCE6F3, control border #7287A3, soft blue #E5F1FF and sky #B8E6FF. Income and success use #067456, expense and error use #B03B42, pending uses #784800. Preserve category and payment method colors from data. Noto Sans Thai. Hierarchy page/section/body/secondary. Card radius16px, control11px; desktop gap16/pad18; mobile gap11/pad12; input min46px; touch action min44px. Verify contrast and use labels not color alone

Theme QA (2026-12-26). Lint, typecheck, 143/143 tests and production build passed. Chromium rendered all six routes and the entry dialog with synthetic data at 320, 390, 768, 901 and 1366px without document overflow. Checked the date picker, searchable select and entry type hover at 390 and 1366px, plus the production preview login screen. No live account access, Firebase usage measurement or deployment.

### 11.2 Layout & navigation

Desktop sidebar/topbar, mobile bottom nav + add action; Reports accessible via Settings per Prototype. Shared page header/summary cards/action hierarchy. Desktop planning two columns, mobile compact summary and outstanding first. Tables -> stacked rows on small screens, horizontal scroll only for necessary tables. Keep each page appropriate to purpose

Route changes update the document title and focus the main landmark. Selecting the active menu returns to the top without clearing filters. Query-only changes keep focus management with the editor. Reserve the measured mobile navigation height, including the safe area. Account identity is available from the header by touch or keyboard.

Settings shortcuts reflow with text size. Keyboard activation focuses the destination heading below the sticky header. Forecast links include the item name in their accessible name. Forecast actions use the shared 44px minimum target. Allow amounts to move to a separate line on narrow layouts before breaking digits.

### 11.3 Shared controls & states

Use the shared RefreshButton for overview, reports, ledger and settings. Pending reads disable refresh and show an hourglass even with reduced motion. The primary report view stays filled and selected period controls use an outline. Editor saves announce progress, lock repeat submissions and keep the draft on failure. Retry from the same form after reviewing the focused error.

Searchable dropdown/autocomplete Thai/English, arrow/Enter/Escape, focus restore, empty state, ARIA and overlay positioning. Date/month picker Thai Gregorian year, min/max, keyboard/manual, real today. Native controls where suitable; shared component once. Form progressive disclosure, validation close to field, double-submit disabled, destructive confirm. Loading/empty/error distinct, toast only after successful commit. Chart accessible textual summary, negative values and target visible. Keyboard focus, reduced motion, touch QA

Planning editors confirm dismissal of modified drafts. Partial payment starts blank, while a forecast link preserves its planned amount. Preview remaining liability using the current balance plus any edited payment, or zero for a confirmed final bill. A deferred forecast slice is not a payment. Statements allow zero for individual components. What-if purchase and cash advance drafts stay separate within the open dialog. Compare moves keyboard focus to results and closing returns it to the trigger.

Settings editors guard unsaved changes. Keep billing days per method type within the draft. Category budgets show the allocation balance and prevent duplicate category selection. New subcategory rows can be removed before saving, existing rows use archive. The planning view opens with the preferred 6 or 12 months. Switching the visible range there does not overwrite preferences.

Editors with a discard message guard browser exit and indexed HashRouter Back/Forward traversals. Register the history guard before mounting HashRouter. A cancelled traversal returns to the original index without pushing an extra entry. Drafts remain in memory only. Escape inside a dialog leaves its parent ledger row open. Split expenses preview the difference from the original total in satang. Cancelling a Shell quick add returns to its originating history entry. The ledger keeps its selected tab and due month in the URL. Dashboard links open the finance editor at the opening cash or living budget field without saving changes.

## 12. Coding Standards

### 12.1 General

TypeScript strict, camelCase/PascalCase, consistent filenames; avoid any and unjustified non-null assertions. Zod parse unknown DB/import/form data; explicit nullable. Pure finance functions take input + today/config, never read UI or SDK. One money/date helper. React hooks rules; controlled fields as needed; no derived state duplication. Keep functions clear, no arbitrary line limit

### 12.2 Data access

Typed functions e.g. listTransactionsForMonth(uid,month,cursor), saveTransaction, loadPlanningInputs. Query logic outside render; one cache; errors normalized. Validate before write; atomic only when required; prevent async race/duplicate submit. No writing generated occurrences via effects. Source control rules/indexes. No admin SDK

### 12.3 Developer / AI agent rules

Read relevant sections and prototype first. Change only necessary files, use smallest correct solution. No abstractions/dependencies for hypothetical requirements; refactor only clear duplication or measured issues. No mock framework, generic enterprise logging or extra Markdown docs. Lint/typecheck/test/build per phase. Record material behavior decisions here, not silently change formula. Definition of Done: usable feature, valid input/errors, persistent data, responsive, targeted regression tests, no unnecessary reads/writes and no critical bug. Don't wait for perfection to proceed

## 13. Data Management

### 13.1 Setup & configuration

Idempotent default master/config after owner login, editable, no actual/demo transactions. Archive keeps references; effective month config preserves history; distinguish initial loading from empty state

### 13.2 Import existing transactions

- รายการรับจ่ายและรายงานส่งออกด้วยตัวเขียนเดียวกัน ชื่อ `my-money-transactions-<scope>.csv` ใช้ UTF-8 BOM, CRLF, วันที่ ค.ศ. YYYY-MM-DD, จำนวนเงินบาททศนิยมสองตำแหน่ง และ `format=my-money-transactions-v1` ทุกแถว คอลัมน์นิยามที่ `csvColumns` สลับลำดับได้ ชื่อที่ขึ้นต้นด้วยอักขระสูตรและอัญประกาศเดี่ยวได้รับการป้องกันและถอดคืนเฉพาะไฟล์รุ่นนี้ ขนาดสูงสุด 20 MiB ทั้งสองทาง
- ตั้งค่า → จัดการข้อมูล → นำเข้า CSV ตรวจรุ่นจากหัวตาราง รองรับไฟล์ทริปเดิมแยกตามรูปแบบเดิม CSV รายงานเก่าที่ไม่มีรหัสรายการต้องส่งออกใหม่ ใช้ transactionId เดิมเพื่อตรวจรายการเดิม รวมรายการลบ ไม่แก้ไขรายการที่มีอยู่ รับรายรับและรายจ่ายทั่วไปทั้งสำเร็จและรอดำเนินการ ตรวจรหัสและชื่อหมวด หมวดย่อย วิธีชำระ และทริปที่ใช้งานได้เทียบกับปลายทาง สร้างทริปใหม่เฉพาะแถวที่เลือก ตรวจชื่อ/วัน/ยอด/ประเภทที่อาจซ้ำและ slipHash แล้วจองเลขอ้างอิงพร้อมเขียนรายการ ไม่ส่งออกรูปหรือเลขอ้างอิงสลิปดิบ ไฟล์มีข้อมูลส่วนตัวและค่าแฮช เก็บไว้ในที่ปลอดภัย
- แถวบัตรเครดิต Pay Later งวดผ่อน เงินกู้ รายการเชื่อมแผน และรายรับแทนประมาณการเป็นข้อมูลอ้างอิงใน CSV หากต้องการคืนความสัมพันธ์ ประวัติการแก้ไข และข้อมูลทั้งระบบให้ใช้ JSON ตาม §13.3
- ตั้งค่า → จัดการข้อมูล → อัปเดตยอดจาก CSV ใช้ My Money CSV รุ่น 1 ที่แก้เฉพาะคอลัมน์จำนวนเงิน (บาท) จับคู่ `transactionId` กับรายการปัจจุบันและแสดงยอดเดิม ยอดใหม่ และผลต่าง เริ่มต้นโดยยังไม่เลือกแถว ให้ผู้ใช้ติ๊กทีละรายการและดาวน์โหลดสำรองก่อนยืนยัน รองรับรายการทั่วไปและรายรับแทนประมาณการ รายการอ้างอิงบัตร ผ่อน กู้ และยอดชำระที่เชื่อมแผนจัดการจากรายการเดิม
- การอัปเดตยอดตรวจข้อมูลเทียบกับตัวอย่างและตรวจรายการอีกครั้งใน Firestore transaction ชุดละไม่เกิน 100 แถว เขียนเฉพาะจำนวนเงิน เวลาที่แก้ และ revision หากขัดข้องให้ตรวจตัวอย่างใหม่ แถวที่ยอดตรงกันแล้วจะข้าม และต้องเลือกแถวที่เหลืออีกครั้ง
- ตั้งค่า → จัดการข้อมูล → ลบรายการจาก CSV ใช้ My Money CSV รุ่น 1 ที่ข้อมูลและยอดตรงกับรายการปัจจุบันตาม `transactionId` แสดงรายการและผลต่อยอดสรุป เริ่มจากไม่เลือกแถว สำรองก่อนยืนยัน ใช้การตรวจข้อมูลและแบ่งชุดแบบเดียวกับการอัปเดต ลบแบบเก็บประวัติโดยบันทึก `deletedAt` และปิด `planningRelevant` พร้อมคงเลขอ้างอิงสลิป แถวที่ถูกลบแล้วจะข้ามเมื่อตรวจซ้ำ

Use a private UTF-8 CSV of individual transactions. Inspect headers, date formats, Thai Buddhist years, currency, statuses, categories, cards and links before import. Review unknown values and check for duplicate transactions.

MVP CSV converted from Excel acceptable; add one XLSX library only if necessary. Preview mapping/invalid/skipped/duplicates/totals, confirmation. Deterministic import key from stable source sheet/row identity + normalized values; exact reimport skip; ambiguous match review. Query keys in chunks; bounded batches ~100–200, partial failure report/idempotent retry. No auto-create plans from names. Backup first

Trip-aware import (post-release): CSV fields `tripId`, `ชื่อทริป`, `tripStartDate` provide a stable master ID, display name and reference date. `tripStartDate` in the private prepared file is the earliest recorded expense date for that ID, not a verified travel start date. Empty trip fields are permitted for ordinary expenses; partial/inconsistent metadata is rejected. Keep notes separate. Preview creates prospective masters in memory, then the import transaction creates missing masters only for selected rows together with ledger writes; checks both category and trip master revisions. No overwrite of existing trip names; reimport uses existing IDs and unchanged deterministic transaction keys. Existing category mapping/ambiguity safeguards remain. See §16.11.

### 13.3 Export & recovery

- ก่อนเขียนจากหน้าจอยืนยัน เทียบข้อมูลปัจจุบันกับชุดที่ใช้แสดงตัวอย่างและดาวน์โหลดสำรอง โดยไม่เทียบเวลาส่งออกหรือลำดับเอกสาร หากต่างกันให้ตรวจใหม่ ตรวจข้อมูลหลักทั้ง 6 เอกสารในแต่ละธุรกรรมกู้คืน และตรวจรหัสปลายทางกับเลขอ้างอิงสลิปก่อนเขียนในชุดเดียวกัน CSV ที่ใช้เลขอ้างอิงสลิปซ้ำ หรือใช้รหัสรายการต้นทางเดียวกันใน CSV ทริปกับข้อมูลที่ขัดแย้งกัน จะข้ามทุกแถวที่ขัดแย้ง
- เมื่อยืนยันผลไม่ได้ให้ตรวจไฟล์เดิมกับข้อมูลล่าสุดอีกครั้ง คงแถวที่ผู้ใช้ไม่เลือกไว้ และให้ดาวน์โหลดสำรองใหม่ก่อนยืนยัน การเขียนเป็นชุดไม่ได้ล็อกทุกอุปกรณ์ การตรวจรายการที่มีชื่อ วันที่ ประเภท และยอดเหมือนกันแต่ต่าง ID เป็นการตรวจ ณ เวลาอ่าน จึงควรหยุดใช้งานอุปกรณ์อื่นจนจบ

- ตั้งค่า → จัดการข้อมูล แยก JSON ทั้งระบบกับ CSV รายการรับจ่าย ส่งออก CSV รายเดือนได้ที่นี่โดยอ่านเดือนที่เลือกเมื่อกดดาวน์โหลด ช่วงวันและทริปเลือกจากหน้ารายการรับจ่าย เก็บเฉพาะเวลาที่สั่งดาวน์โหลดสำรองล่าสุดใน localStorage แยกตามบัญชีบนเครื่องนี้ เวลาไม่ได้ยืนยันว่าไฟล์ถูกบันทึกลงเครื่องสำเร็จ
- นำเข้าและกู้คืนผ่าน 3 ขั้น เลือกไฟล์ ตรวจรายการ ยืนยัน อ่านไฟล์ในเครื่องก่อน และอ่านข้อมูลปัจจุบันเมื่อกดตรวจเท่านั้น ตัวอย่าง CSV ค้นหาและกรองรายการที่เลือกหรือข้ามได้ แบ่งหน้า 15 แถว ผลรวมและการยืนยันครอบคลุมทุกหน้าที่เลือก ตัวอย่าง JSON นับเฉพาะเอกสารที่ต้องคืนและผลต่อเงินสดจากรายการที่จะเพิ่ม หากไม่มีการเปลี่ยนแปลงให้ปิดได้โดยไม่เขียนข้อมูล ต้องดาวน์โหลดสำรองปัจจุบันและติ๊กยืนยันก่อนเขียนเสมอ

- JSON v1 เก็บเอกสารหลัก 6 รายการและข้อมูล transactions, plans, statements, adjustments, monthlyConfigs, paylaterBills, scenarios รวมรายการที่ลบแบบ soft delete เก็บเวลาของเอกสารตั้งค่าใน configAudit เมื่อมี รองรับไฟล์เดิมที่ไม่มีฟิลด์นี้ สร้าง month ของประวัติงบจาก effectiveMonth และสร้าง slipReferences จาก slipHash ของรายการรวมรายการที่ลบ ตรวจดัชนีเทียบกับรายการทุกครั้งที่อ่านชุดสำรอง
- ตรวจขนาดไฟล์ UTF-8 ไม่เกิน 20 MiB แล้วอ่าน JSON กลับมาเทียบเอกสารก่อนดาวน์โหลด กู้คืนเฉพาะพื้นที่เริ่มต้นหรือข้อมูลที่มีอยู่ตรงกันทั้งหมด เขียนชุดละไม่เกิน 100 เอกสารหลักรวมแผนกับรายการต้นทางในชุดเดียวกัน และเขียนดัชนีสลิปพร้อมรายการ อ่านข้อมูลกลับเพื่อตรวจเทียบหลังเขียน จึงมีค่าอ่านเพิ่ม การกู้คืนหลายชุดไม่มี rollback ทั้งไฟล์ หากขัดข้องให้หยุดแก้ไขจากทุกอุปกรณ์และใช้ไฟล์เดิมกู้ต่อ
- ชุดทดสอบจำลองแยกต้นทางและปลายทาง เทียบเอกสาร เงินสด ยอดคงเหลือ Dashboard รายงาน ปฏิทิน ทริป ภาระ และประมาณการ 12 เดือน รวมถึงการกู้ซ้ำและการหยุดกลางทาง

CSV scoped complete data, UTF-8 BOM if useful for Thai Excel, quote fields and neutralize formula injection, include cash treatment/link/card info. JSON backup owner collection data + schemaVersion + exportedAt; local download, no auth secrets/cloud storage. Restore preview/schema/ref validation, backup current, explicit confirmation, merge-by-ID or restore into empty database, no automatic destructive replace. Batch/progress/retry. Hard purge deliberate only after backup. No automated backup service or separate migration documents

## 14. Testing & Quality Assurance

### 14.1 Lean strategy

Phase 9.3–9.5 review (2027-01-01). Compare the synthetic shell at 390 and 1366px with the clock fixed at 2026-12-31 noon in Bangkok. Check all five routes at 100%, 125%, 150% and 200% text. The expense fixture with `state=retry-save` holds the first write until `finish-test-save`, then simulates a network failure. The second attempt succeeds locally. Settings with `state=refreshing` exercises the disabled controls.

Hallmark static app scan of `src` with the modern-minimal genre. Direct CSS color findings fell from 57 to 0. Review the remaining findings by purpose.

- 16 FAIL. Keep date ranges and compact Thai separators (19, 63), category defaults stored as emoji (30a), settings landmark headings (54) and the scalable trip margin (24a). The five stylesheet stamp notices (20) are tool metadata. Modal scroll locking (34), native disabled controls with explicit colors and cursor (39a), and sticky controls in distinct scrolling areas (56) need behavioral checks when layouts change.
- 233 REFLEX. Preserve intentional spacing outside the 4px scale (24b) and file type emphasis in data tools (38iii). These are review prompts, not a reason to resize all controls.
- 12 WARN. Retain wrapping for long Thai actions, shared button sizing, secondary actions, the trip marker and popup edges. Check heading balance and inherited tabular figures in the rendered UI. Do not suppress findings or change stored category and payment colors.

- Run `npx playwright install --with-deps --only-shell chromium` once after installing dependencies, then `npm run test:e2e`. The Pages workflow runs the Chromium suite after unit tests and before the Firebase-configured build on pushes to main and manual runs. A failed test blocks deployment. CI runs two workers against the isolated Vite harness on port 4174 with synthetic data and no Vite environment files. Local runs can opt into an existing dev server on port 3000 with `E2E_USE_DEV=1`. The Firestore emulator suite remains a separate check.

- `npm run test:emulator` runs the isolated data-management browser suite. Prerequisites are Java 21 (PATH or JAVA_HOME), Playwright Chromium and a local Firestore emulator JAR (set FIRESTORE_EMULATOR_JAR or place cloud-firestore-emulator-v1.22.0.jar in node_modules/.cache/money-emulator). The Windows runner also recognizes the portable Temurin 21.0.13.1+2 JRE in this cache. Runtime downloads and private data are not part of the repository.
- This suite starts a fresh loopback-only demo-my-money Firestore process, uses a temporary copy of firestore.rules with two synthetic owner IDs, and supplies mock user tokens via connectFirestoreEmulator. The dedicated Vite server does not read .env, the browser blocks non-test origins, and the suite never deploys rules. It checks unauthenticated, unknown and cross-owner access, drives DataPanel JSON download and restore between two accounts, reloads and compares re-exported data except exportedAt, and compares calculated balances and plans. It also tests interruption after a committed batch, concurrent CSV imports with the same slip hash but different IDs, and replay of a CSV file through a second browser context. Authentication provider login, production rule deployment, network failures during a commit and production quotas are outside this test.

Vitest financial pure functions; Playwright Chromium critical journeys + responsive; targeted Safari/mobile touch manual check before release. Firebase Emulator for auth/rules/repository integration; install Java/CLI when needed per emulator requirements. Synthetic data only; no production test writes except deliberate owner smoke with cleanup. No exhaustive snapshots/mock-every-component

### 14.2 Financial & security checks

Money parse/round/safe integer, dates/leap/clamp/cycle, cash semantics, pending settle, recurring/prior paid/cancel, full/partial/edit/delete, card estimate/statement/rollover/partial/no duplicates, concurrent guards, living/forecast/simulation, v0.6 fixture, unknown debt allocation. Rules unauthenticated/other UID deny all reads/writes/list; owner scoped allow; outside path deny

### 14.3 Acceptance journeys

1. Login/logout, protected reload
2. Quick Repeat draft no automatic save/link
3. Searchable dropdown/date picker keyboard/touch
4. Category suggestion explicit confirmation
5. Actual expense persistence
6. Actual income
7. Create recurring bill and pay
8. Create installment
9. Partial payment
10. Pending -> actual, no duplicate forecast
11. Card purchase -> estimate -> confirmed statement
12. Pay statement/rollover
13. Edit/delete linked actual reopens balance
14. Simulation no write
15. Cash totals across pages
16. Layout after edits (320/390/1440 plus tablet sample)
17. Archived master history preserved/excluded from repeat
18. Import duplicate prevention, backup restore roundtrip
19. Rules/error states and measured read/write budget

#### Visual regression and cross-browser checks

Run `npm run test:e2e -- e2e/visual.spec.ts` against the isolated harness. The suite fixes Bangkok time, waits for fonts and blocks non-loopback requests. It covers the five main views, entry, split and partial payment dialogs, large text, touch input and rotation. Run each engine separately because the harness owns port 4174. Append `--browser=firefox` or `--browser=webkit` after installing the corresponding Playwright browser. Set `E2E_CHANNEL` to `chrome` or `msedge` for an installed Chromium channel and unset it before returning to the default suite.

Bundled Chromium on Windows compares eight cropped PNGs in `e2e/visual.spec.ts-snapshots` with a 0.2% pixel difference allowance. Other engines and Linux CI run the layout and interaction assertions without Windows pixel comparisons. Routine runs never update baselines. For an intentional UI change, inspect the actual and diff images in `test-results`, run `npm run test:e2e -- e2e/visual.spec.ts --update-snapshots=changed` on Windows, review the changed PNGs and rerun without the update flag. Use synthetic fixtures only.

### 14.4 Release gates

Phase 9 local QA (2027-01-01). Lint, TypeScript, production build and 238 unit tests passed. All 76 Chromium tests passed, including the eight screenshot comparisons. The separate local Firestore emulator suite passed with Java 21. Playwright Firefox exposed 51px of horizontal overflow in the planning header at 320px with 200% text. Wrap the heading and action when space is insufficient. After the fix, the nine layout and interaction cases passed on each of Chrome, Edge, Firefox and WebKit on Windows. Physical iOS and Android devices, Safari, NVDA and VoiceOver remain unverified. Touch was simulated. No production account or deployment was used for these checks.

On 2026-12-28, local checks through `8de7637` passed lint, TypeScript, 231 Vitest tests, 32 Chromium tests and a production build. The separate Firestore emulator run at `8d7393b` verified recovery and concurrent imports. A 20-way split refreshed 334 ledger documents in two requests with unchanged cash totals. These are emulator measurements. Hosted CI, Safari and physical touch testing remain unverified. See [handoff 010](handoff/2026-12-28_010_release-readiness.md) for scope and reproduction steps.

Lint, typecheck, unit, build, E2E critical paths; no known critical financial/security issue. Record actual results/usage in this file at phase completion. Prototype tests don't substitute for React/Firebase tests

## 15. Deployment & Operations

### 15.1 Local bootstrap (PowerShell)

Existing repo D:\Development\Repos\Others\HTML\my-money has prototype.html and this document. Do not scaffold into nonempty root and select remove files. Safer create temporary sibling, copy template only after conflict check. Node 24 LTS + npm installed. Commands:

```powershell
Set-Location 'D:\Development\Repos\Others\HTML\my-money'
node --version
npm --version
git status --short

$stage = Join-Path (Split-Path -Parent (Get-Location).Path) 'my-money-vite-init'
if (Test-Path $stage) { throw 'Temporary folder already exists.' }
npm create vite@latest "../my-money-vite-init" -- --template react-ts
if ($LASTEXITCODE -ne 0) { throw 'Vite scaffold failed.' }

$items = Get-ChildItem -LiteralPath $stage -Force | Where-Object { $_.Name -notin @('.git','node_modules','dist','README.md') }
$conflicts = $items | Where-Object { Test-Path (Join-Path (Get-Location).Path $_.Name) }
if ($conflicts) { $conflicts | Select-Object Name; throw 'Existing path conflict; inspect before copying.' }
$items | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Get-Location).Path -Recurse }

Add-Content .gitignore @'

# Private personal data
*.xlsx
*.xls
*.csv
*.backup.json
/backups/
/.env
/.env.*
!/.env.example
*service-account*.json
*serviceAccount*.json
/firebase-debug.log*
/firestore-debug.log*
/playwright-report/
/test-results/
'@
git check-ignore finance-import-ready.csv
if ($LASTEXITCODE -ne 0) { throw 'Private CSV file is not ignored.' }
npm pkg set name=my-money
npm install
npm install firebase react-router-dom @tanstack/react-query zod lucide-react @fontsource-variable/noto-sans-thai
npm install -D tailwindcss @tailwindcss/vite vitest @playwright/test
npm run dev
```

If scaffold prompts, choose no experimental options, no automatic install/run, npm. Temp sibling stays outside repository; delete manually only after verifying copy. Skip README to keep one Markdown document. Tailwind plugin + CSS import, font import, router/providers wired in Phase 1; installation alone not configuration. Install Chromium with npx playwright install chromium when starting QA. Firebase CLI/Emulator/import parser when needed. No Firebase login/deploy now. Owner runs commands personally

### 15.2 Firebase setup

Console: Spark project, register web app, Email/Password enabled, manually create owner, copy UID, Firestore Standard production mode; deploy reviewed rules/indexes before actual writes. Authorized domains localhost if needed and username.github.io. .env.local with Firebase Web SDK values, .env.example only placeholders. Environment variable names:

- VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID
- VITE_FIREBASE_APP_ID, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_STORAGE_BUCKET (only needed SDK config fields)
- VITE_ALLOWED_UIDS (comma-separated exact Firebase Auth UIDs, routing convenience; authoritative authorization remains in deployed rules). VITE_OWNER_UID remains a backwards-compatible single UID fallback only if the new list is absent/blank; malformed nonblank lists fail closed. Keep the configured lists in local env, Actions variables and published rules consistent.

No credential values in document. Use Firebase CLI on demand, verify selected project; deploy only firestore:rules,firestore:indexes. Do not enable Hosting/Functions or billing

### 15.3 GitHub Pages

GitHub Free Pages public repo; deployed assets public even when eligible private repo. Never commit private Excel/CSV/backup/credential. Use git check-ignore and git ls-files to verify private files before push; gitignore doesn't erase tracked history, inspect if ever committed. Repo branch currently main; use actual default branch, don't rename needlessly. Vite uses relative base './' for static Pages hosting; verify asset URLs on the deployed project site. HashRouter #/planning no server rewrites

Settings > Pages > GitHub Actions. Push default branch/workflow_dispatch -> checkout -> setup Node LTS + npm cache -> npm ci -> lint/typecheck/unit/build -> upload only dist -> deploy Pages. Use current official action versions; least permissions contents read/pages write/id-token write, github-pages environment, concurrency group. VITE_ identifiers via Actions variables; no admin credentials. No Excel/prototype/backup copy into public/dist. Verify HTTPS and owner rules. Rollback revert + redeploy, check data schema compatibility. Firebase Usage and browser diagnostics sufficient, no monitoring service

### 15.4 Git standards

Conventional commits feat/fix/refactor/docs/test/chore. Explicit git add paths after privacy review, not blanket git add. Keep prototype freeze intact. Commit package-lock.json. Backup before schema migration, record decisions/results here. No extra README or Markdown report

## 16. Development Roadmap

### 16.1 Mandatory lean delivery policy

**Five phases only. Do not over-engineer or stretch phases.** Work in small vertical slices, usable as soon as possible, complete Prototype features before optional polish. No separate foundation/architecture framework project. No speculative layer, generic library, complex schema engine, test framework, CI platform, long refactor or feature expansion. Reuse standard components and SDKs. Reversible decisions choose simple defaults; only fix blockers for data integrity, security, usability or required behavior. Stop polishing when exit gate passes. Do not invent duration promises; record blockers and actual progress. Every phase ends with a working app, focused tests, lint/build and brief status here. No separate docs

### 16.2 Phase plan

| Phase | Deliverable | Work | Exit gate |
|---|---|---|---|
| 1 Foundation + Auth + Masters | Running React shell with real owner login | Vite/Tailwind/font/router, Firebase rules/config/query cache, master/config seed and CRUD | Protected login/logout, master persists, rules reject other UID, build |
| 2 Transactions | Usable daily ledger | CRUD actual/pending, filters/date/money, month cache, repeat/suggestion, payment/card selection, CSV | Save/edit/delete persist; filter accurate; no keystroke queries |
| 3 Planning + Cards | Complete obligation workflow | Recurring/once/installment, due/plan/statement tabs, full/partial/link, adjustment/rollover, simulation | No double count; edit reopens; concurrency guards tested |
| 4 Dashboard + Reports | Integrated financial overview | Shared forecast/budget/cash, milestones, reports, comparison, responsive polish | Fixture parity, all five menus, measured quota, fix observed bottlenecks only |
| 5 Data + Release | Deployable personal MVP | Minimal import/backup/restore, E2E/rules, GitHub Actions/Pages and user smoke | Critical journeys pass; protected data; quota reasonable; real deployment |

No additional phase required to complete MVP. Import/backup minimal as agreed; CSV import sufficient if Excel conversion works. No out-of-scope features

### 16.3 Implementation tracker

| Phase | Status | Notes |
|---|---|---|
| 1 | Completed (owner-reported acceptance) | Owner configured Firebase, logged in and marked the manual acceptance checklist complete. 27/27 tests; Codex synthetic responsive QA passed. Emulator verification remains a release regression task. |
| 2 | Accepted with follow-up verification | Owner installed index and committed. Codex verified live income/expense CRUD, expense reload, cross-month edit, pending/settled, history, search/CSV and no document-level overflow. Card checks moved to Phase 3; query counts/range filters/full keyboard regression remain open. |
| 3 | Accepted with follow-up verification | Owner committed after Codex live payment/card matching, partial/full, coverage, rollover and cleanup checks passed. Concurrent tabs, full dialogs and immediate cash-flow verification of rollover remain follow-up. |
| 4 | Implemented and committed — final regression pending | Live reconciliation and measured dev estimates passed in tested cases; remaining financial/report and responsive acceptance moved to Phase 5. |
| 5 | Data management implemented — release gates pending | CSV import, backup and non-destructive restore; 117/117 automated tests, 6/6 isolated Playwright checks. Live/emulator acceptance and GitHub Pages workflow/deploy pending. |

### 16.4 Phase 1 implementation notes (2026-12-09)

- Implemented React/Vite shell, HashRouter, Tailwind v4, self-host Noto Sans Thai, responsive navigation, login/logout/reset, owner-only route gate, Firestore memory cache and TanStack Query singleton.
- Settings: category/subcategory create/edit/archive, methods/cards, income/budget assumptions, preferences, idempotent bootstrap. No sample financial data written. Basic settings date/select controls use native inputs; shared searchable/custom date controls will be introduced with Transactions in Phase 2 rather than delaying Phase 1.
- Normal bootstrap requires five document reads (mock test); first initialization reads again in transaction and creates only missing documents. Cache reused across menus. Config revision checks and atomic snapshot; snapshots in monthlyConfigs represent effective-month boundaries; future resolver chooses latest effective snapshot/default not after requested month. No production quota measurement yet.
- Dev URL http://localhost:3000; Vite relative base './' supports GitHub Pages project/root URLs with HashRouter. Default branch is main. Five mobile menu links during Phase 1; add-entry action follows Phase 2.
- Tests: strict TypeScript / production Build / ESLint pass; Vitest 27/27 (12 money/date, 10 schema, 5 mocked repository); visual QA on actual login and isolated synthetic settings at desktop 1440/mobile 390/320 including narrow dialog. No production auth bypass, fixture removed. Build login JS 131.85 KiB-equivalent reported kB gzip; protected OwnerApp 168.33 kB gzip, SettingsPage 7.39 kB gzip. Vite reports a >500 kB uncompressed protected chunk (Firebase/validation), deliberately lazy loaded after authentication; no size warning suppression.
- Owner subsequently confirmed Firebase setup, real login and marked the manual acceptance checklist complete; Phase 1 closed on owner-reported acceptance. Codex reported synthetic Settings CRUD and responsive checks at 320/390/768/1024/1440px, not live persistence. Emulator verification is still pending for release; do not misrepresent mock tests as real Firebase security verification.

### 16.5 Phase 2 implementation notes (2026-12-09)

- Transactions route lazy-loaded after authentication. Income/expense create/edit/soft delete, status/date validation, actual cash totals (card purchases and loan proceeds distinguished), pending totals, month/custom range search/filter, CSV export, Quick Repeat and explicit category suggestions implemented. Mobile center quick add and desktop quick add; Reports accessible through Settings. Reusable Editor, SearchSelect and Thai Gregorian DatePicker shared with Settings where appropriate.
- Firestore canonical transaction schema in feature domain/repository. Month query filters deletedAt=null + month, orders date descending, uses implicit document-ID tie-break and document cursor, pages 200 until complete. Render 50 at a time locally; custom range explicitly applied, max 12 months per selection to bound reads. Cached current/selected months reused, previous month history loaded only when requested; no per-keystroke queries or realtime listeners. No derived summary writes.
- Save ordinary entry uses one transactional document read and one write for stable create ID/idempotence and revision protection (rather than blind setDoc). Cache updated only for complete affected months, incomplete active scope refetched; no whole-ledger reload. Card purchases persist billingMonth/cardDue, advance sparse cycle guards atomically (extra reads/write). Card entries are not cash out. Before Phase 3, confirmed-cycle changes and linked payments are blocked rather than risking reconciliation errors. Plan matching, forecast, statements and linked edit/delete behavior are Phase 3–4 work, not implemented as fake placeholders.
- Tests: 49 cumulative (27 existing + 17 transaction domain + 5 mocked repository); cursor pagination, idempotence, revision conflicts, soft-delete and card guard. Visual QA with synthetic cached rows and isolated entry at 320/390/768/1024/1440px; fixed calendar half-column stretch, select scrolling and narrow filter layout. Temporary fixture removed and managed preview stopped. No live transactions created or personal data inspected. Production protected chunk remains above Vite warning threshold; Transactions lazy-loaded separately, no new dependencies.
- Live acceptance: ensure transactions composite index from firestore.indexes.json is enabled in Firebase project (deploy indexes only if not already present). Owner runs dev server, logs in, then Codex tests actual app with uniquely named synthetic QA entries; edit/move month, reload, pending/settled, card date/cash semantics, repeat/suggestion, filters and CSV. Clean up only test entries via UI. Test 320/390/768/1024/1440px. Report actual persistence separately from fixtures, avoid credential exposure or existing-data changes. No production quota measurement yet.

- Phase 2 acceptance report (2026-12-10): Codex tested the real application with two synthetic transactions. Expense survived full reload; edited income appeared in the target month but was not separately reloaded before cleanup. Pending/settled, future status, repeat/suggestion, keyboard category selection, CSV and visible soft-delete behavior passed. No confirmed bugs; no code changes by Codex. Card was unavailable, so card-cycle verification remains part of Phase 3. Query counts, custom range/negative filter cases, full focus behavior and all-control visual coverage remain follow-up tasks for Phases 4–5. No independent document inspection or measured production quota claimed.

### 16.6 Phase 3 implementation notes (2026-12-10)

- Implemented lazy-loaded Planning page, due/all/card tabs, month selector, outstanding and overdue breakdown, settled history, recurring/one-time/installment plans, 0%/fixed/flat/reducing/custom schedule, prior-paid and down payment, plan pause/cancel/resume, derived completion, reschedule and estimated-bill finalization. Simulation is client-only before explicit save, using actual current-month entries and latest applicable finance assumptions; 97-month horizon. Full Dashboard/Reports and running cash presentation remain Phase 4.
- Occurrences remain derived in memory; stable IDs as §4.3, no generated future documents. Payment uses existing transaction or a new canonical transaction with link. Ledger provides explicit post-save match action and linked-payment management through Planning, instead of loading planning data into every transaction form. Existing actual linking preserves its date, amount and payment method. Partial unlinked pending reduces its original pending remainder and creates one actual; full pending settles the same document. History-bearing plan terms are locked; adjust individual estimated bill or create a new future plan rather than overwrite prior terms. Resume restores the original paused obligations; cancellation starts today and preserves earlier history.
- Statement confirmation covers eligible same-card due-month occurrences once; recorded purchases are included in statement purchases; minimum/planned amounts are references, not paid status. Rollover transfers liability without fake cash movement and downstream cash allocation reaches original covered installment. Paid or carried-out statements are locked until dependent payments/rollover are reconciled. Confirmed-cycle purchase corrections permitted within confirmed purchases total, guarded against concurrent edits, without modifying confirmed statement automatically; UI asks owner to review statement.
- Planning inputs load on demand and share one UID-scoped cache: plans, adjustments, monthlyConfigs, statements and only transactions where planningRelevant=true. Guard snapshots precede dependent reads; cursor 200; no whole ordinary transaction history, polling or listeners. Read/validate relevant revisions before atomic write, including affected plan, statement, cycle and master/config; advance guards on payment/cover/rollover. Virtual adjustment optionally stores name/type/categoryId snapshot to preserve linked assumptions when settings change. Cache updates affected complete month and planning scopes; finance changes invalidate planning history. Additional confirmed-card correction reads only when needed, with cycle guard check. No new dependency or security-rule expansion; existing monthly ledger composite index retained. Actual quota and concurrency still require live/emulator verification.
- QA: Build/TypeScript, ESLint and Git diff check passed; 80/80 Vitest across seven files (49 previous, +1 transaction repository, +27 planning domain/write-set, +3 mocked transaction commit). Verified synthetic Browser visuals at 320/390/768/1024/1440px across due/catalogue/cards and sampled plan/payment dialogs, improved desktop action layout. No live authenticated writes, no personal data inspected, no full E2E or comprehensive accessibility claim. Temporary visual fixture deleted and preview stopped. Protected chunk 574.44 kB minified warning remains, lazy loaded after login; Planning chunk ~18.14 kB gzip. No speculative optimization.
- Live acceptance: owner runs localhost:3000 and logs in; Codex checks actual Firebase recurring/once/installment, partial/full, link existing, reschedule, edit/delete reopen, card purchase/confirm/cover/rollover, simulation no write, reload, responsive interactions. If no card exists, ask explicit permission to create one uniquely named synthetic QA card; do not change existing personal settings. Clean only QA records, cancel QA plans with no remaining past-due amounts, remove QA statements in dependency order after deleting QA payments, archive only QA card. Do not claim real guard or query-count verification from mocks. Phase 3 remains pending live acceptance.

- Phase 3 owner-reported live acceptance (2026-12-10): full statement payment persisted after reload; existing 175 transaction finalized estimated 200 bill without duplicate cash; covered 200 installment plus 300 purchases gave a single 500 liability; rollover split 200 December / 300 January, persisted after reload. Immediate cash totals after rollover not independently inspected. QA statements deleted with approval, test transactions soft-deleted, five QA plans cancelled, QA card archived; no outstanding QA liability after reload. No confirmed bugs, 80/80 tests, owner committed. Multi-tab and full responsive dialog coverage deferred to Phase 5.

### 16.7 Phase 4 implementation notes (2026-12-10)

- Both Dashboard and Reports routes now functional and lazy-loaded. Dashboard current-month forecast hero, actual earned/cash out/outstanding and overdue, due action links, installment milestones, actual+pending living budget/category remainders, interactive 6/12 month forecast, detail and recent settled entries. Simulation and Dashboard share forecastPreview; optional planned statement payment splits projected liability across due and following month without creating actual rollover; explicit actual rollover reduces the source obligation first. Financing excluded from forecast income/surplus and included in running cash. No auto-matching; explicit link through Transactions/Planning. Optional opening cash from an earlier month loads complete intervening months only on demand, maximum 12; older opening balances require user to update opening reference rather than show incomplete cash.
- Reports: exact selected date range (max 12 months), month navigation/2-month comparison, actual earned/cash out/net, pending and card purchases separate, category consumption, debt principal/interest/fee/unknown allocation, recurring paid, outstanding debt/card breakdown (not double count covered), contractual plan vs cumulative actual and rollover, UTF-8 CSV from selected transactions. Replays related linked payments in chronological date/createdAt/ID order including outside period to allocate cumulative integer satang; recorded card purchases recognized once at purchase, unrecorded purchases only when allocated from payment. External opening balance not classified as consumption, combined charges/unknown shown separately. Rollover transfers no cash; payment in successor allocated recursively to original components.
- Cache: shared planningInputs and complete month keys; invalidated scopes refetch on mount, merely aged scopes reuse memory until explicit refresh/GC, no automatic focus/reconnect query. Dashboard only current month + planning; no future month queries for forecast. Reports load only applied selected range; no derived summary writes, new indexes or dependencies. Last updated time and explicit refresh. Dev-only anonymous counter in Reports (Dev: Firebase usage estimate): read calls, estimated document reads (minimum 1/page), acknowledged writes/deletes; transaction reads counted per completed attempt, no data/UID, no production panel. It excludes SDK internals, index reads, failed/aborted calls not returned, Auth and billing adjustments; actual console usage must be measured. Example representative cold-open estimates with 150 current transactions, 10 planning-related per month, 40 other docs, 5 bootstrap: 1yr ~315, 3yr ~555, 5yr ~795 reads before query/index overhead (illustrative, not benchmark or billing result); no ordinary full history query. Measure representative live usage before any checkpoint/optimization. 
- Tests: 97/97 across 8 files (17 new overview cases). Frozen v0.6 June fixture reproduces 43,950 earned, 20,814.50 cash out, 49,550 forecast income, 37,066 forecast out, 12,484 forecast remaining. Regression includes pending/budget invariance, financing, historical income, planned and actual rollover, cumulative allocation, no double-count card consumption, covered debt, date range and mock query-cache observer. Build, lint, git diff check pass. Browser screenshot QA with isolated synthetic data for both new pages at 320/390/768/1024/1440; improved tablet layout and progress styles. Not full interaction/overflow automation. Temporary fixture deleted and preview stopped. Build Dashboard 3.71 kB gzip, Reports 4.61 kB gzip route chunks (shared chunks extra); existing 574.07 kB minified protected chunk warning remains.
- Live gate: owner/Codex verifies current totals across ledger/planning/dashboard/reports, category and pending/loan/card semantics, actual cash before/after rollover, forecast selection and budget, custom range/CSV, 5 widths and dev counter warm navigation/filters vs fresh month/refresh. Capture anonymous count differences and actual Firebase Console Usage where available; do not expose personal data or claim billing from dev estimates. No live auth or financial data access by implementation agent. Phase 5 includes import/backup/restore, concurrency, security/Rules, full regression and deployment.

- Phase 4 owner-reported acceptance (2026-12-10): income, settled/pending expense reconcile across three pages; forecast controls, month comparison and five-width report overflow checks passed. Dev counter read calls / estimated document reads: cold Reports 15/29; warm navigation and forecast 0/0; typing/status filters 0/0; uncached month 1/1; refresh 6/13. Small synthetic dataset, not billing; index/retry/Auth excluded. CSV triggered, contents not verified. Three QA entries soft-deleted and no active/pending December entries after reload. Build/lint/97 tests passed; owner committed. Open: loan proceeds, principal/interest, card report and immediate rollover cash, nonzero budget/target, exact range, CSV content, full dialogs and quota at real data volume.

### 16.8 Phase 5 implementation notes (2026-12-10)

- Added lazy-loaded DataPanel under Settings; no new menu, dependency, API, collection, index or rule changes. Import reads a local UTF-8 CSV of individual expense transactions. The prepared data has no income or reliable payment method classification. Review payment methods before importing.
- CSV supports metadata before header, quoted fields, BOM/newlines, ISO/Gregorian/Buddhist dates and integer Excel serials; amounts parsed as integer satang. Explicit category mapping, preview including skipped rows and per-row selection. Ordinary expense only, known paid/pending status; future settled, missing/ambiguous source IDs, card/debt category, invalid rows, unmapped categories and possible same-day/title/type/amount duplicates skipped. Import uses SHA-256 source transaction ID for stable document ID, including soft-deleted records; reimport does not resurrect or overwrite. No auto-created plan, card or category. Owner must review date, amount, real cash meaning and download backup before confirmation. 20 MB/5,000 row limit. Full ledger read only on explicit backup/import/restore operations, pagination 200, transactional batches up to 100; recheck category revision and IDs. Same-file retry after partial failure skips committed IDs. Close other tabs; fingerprint checks are not a global cross-tab uniqueness guarantee.
- Version 1 JSON backup contains canonical workspace, plans, statements, adjustments, effective-month finance history and transactions including soft-deleted rows; preserves financial document timestamp nanoseconds, no authentication credentials, no duplicate planning entries, no arbitrary unknown collections. Workspace/monthly audit metadata is not part of the portable format. Client-side schema, ID/reference and occurrence validation. Restore only into pristine default workspace or compatible subset of same backup; reject extra or conflicting destination docs rather than overwrite. Restore master/config first and remaining records in bounded batches with rechecked destination values; no automatic destructive replace. Partial failure requires same file retry before normal use; backup is not a cross-collection atomic snapshot, close other tabs. Full live restore must be tested in isolated test project/emulator, never overwrite owner workspace to test. Invalidate UID cache after mutation attempt.
- QA: build, strict TypeScript, lint, git diff check passed; 117/117 Vitest across 10 files (15 new domain + 5 mocked repository cases; includes 201-doc pagination and restore retry, 101-row import retry, conflicts). Temporary isolated Playwright 6/6: CSV file/mapping/card exclusion, malformed backup refusal and document/dialog overflow at 320/390/768/1024/1440px, unauthenticated redirect on five real routes. No authenticated Firebase writes, no complete live UI regression, no emulator test executed. Fixture removed and server stopped. DataPanel route 7.96 kB gzip; existing protected chunk 574.25 kB minified warning retained. No speculative optimization.
- Release blockers: workspace tool denied creation of placeholder environment file and Pages YAML due to secret-file/content policy; no bypass attempted. Owner/Codex must create .github/workflows/pages.yml and optionally placeholder env example locally, use public SDK identifiers via GitHub Actions variables (names in section 15.2), Node 24, npm ci/lint/typecheck/test/build, check tracked private files and upload dist only. Build job read-only contents/pages access; deploy job pages write and OIDC token permission, github-pages environment, main push/manual trigger. Verify official action versions (GitHub Pages docs, 2026-12-10). No remote upstream configured in last status; no push, commit, deployment, credentials or Firebase rules publication performed here.
- Final release acceptance: Codex verify live synthetic import/duplicate retry/cleanup, JSON export contents locally, isolated restore roundtrip and conflicts; owner or emulator rules deny unauthenticated/other UID and outside path. Regression unresolved Phase 1–4 cases, including real rollover cash, budgets, range/CSV, two-tab conflict, keyboard/touch and all five widths. Use synthetic data in emulator for destructive/restore testing, request confirmation for permanent live deletes. Verify usage after owner-authorized real import, Firebase Console usage separately from dev estimates, production Pages HTTPS/hash routes and owner authentication. Keep release pending until critical financial/security/restore gates and deployment are verified.

- Acceptance attempt (2026-12-10): authenticated Settings data panel opened; JSON backup reported completion, but its downloaded contents were not accessible for verification. Backup-specific development counters reported 10 read calls and 26 estimated document reads, zero writes/deletes; estimates exclude billing adjustments, indexes, SDK retries and Auth. A synthetic CSV was prepared, but the browser file chooser stalled before selection; no import was confirmed and the temporary synthetic file was removed. Live import, duplicate prevention and persistence therefore remain unverified. Import dialog Escape closed it and returned focus to its opener; page-level horizontal overflow was absent at 320/390/768/1024/1440 widths with the initial dialog open, not a complete dialog audit.
- Release preparation: `.github/workflows/pages.yml` now builds on main push or manual dispatch with Node 24, npm ci, lint, typecheck, tests and build; rejects common tracked private file patterns; uploads only dist; deploys using Pages/OIDC with a protected environment and serialized concurrency. Required public Firebase identifiers and VITE_OWNER_UID are repository variables; absent required values stop the build. Relative Vite base and HashRouter confirmed in source. Workflow and deployed site have not been run or verified. Filename history scan and a limited private-key/API-key pattern scan found no matches; this is not a comprehensive secret or personal-data audit. No push, deployment or rules publication performed.
- Local build, lint, typecheck and 117/117 tests passed; existing large-chunk build warning remains. Restore roundtrip/conflicts/interrupted retry and owner/other/unauthenticated/outside-path rules remain unverified in an emulator: Firebase CLI was present, but Java was not found on PATH or in common locations. Phase 4 financial regressions, actual CSV contents/custom ranges, nonzero settings, two-tab concurrency and full keyboard/responsive testing remain open. Release is not ready until these gates, a complete history/content review, and an approved deployment and smoke test are completed. Existing automated/mock tests do not substitute for those checks.

- Follow-up live acceptance (2026-12-10): anonymous server reads under the owner path and outside the app path both returned permission-denied; authenticated-other-UID and authenticated-outside-path checks remain unverified. Prepared private CSV local aggregate: 540 rows, 239,625.04 THB, 513 settled, 27 future pending, no future settled rows, 540 unique nonempty source IDs and no missing trip names. These checks do not replace the application preview, category mapping or duplicate-warning review. The private CSV, workbook and backup extensions are ignored; no matching files were found in the built dist. No real CSV import was confirmed. Build, lint, typecheck and 120/120 tests passed; mocked tests remain distinct from live Firebase. A separate Playwright session requires manual sign-in before upload/download tests; live import/restore, backup inspection and the remaining financial/security regression gates are not complete. No emulator, rules publication, push or deployment was used.
- Authenticated continuation: Playwright setInputFiles synthetic CSV previewed one valid and one invalid row; one imported, persisted after reload, exact reimport selected zero, and the synthetic entry was soft-deleted and absent after reload. The live backup downloaded to an ignored local directory, parsed as version 1 with workspace/planning/transactions, and a credential-key pattern check found none. Same-backup restore preview showed zero additions; a locally modified backup was rejected as conflicting. Neither restore was confirmed, so actual restore writes and interrupted retry remain unverified. Playwright download.saveAs failed through the attached CDP session; Chrome's local download directory was used for inspection instead.
- Real prepared CSV was opened in preview only: six mappings matched their source category names, 540 selected / zero skipped, total 239,625.04 THB, 513 settled / 27 pending, and four same-name/date/amount warnings with distinct source IDs require owner review. Local source checks found 540 unique nonempty IDs and no missing trip names; preview does not expose all underlying IDs or notes for row-by-row validation. No import confirmation. A synthetic loan-proceeds entry appeared separately in Reports and its exported CSV contained the entry; it was soft-deleted. Full principal/interest/card/rollover and nonzero budget/target reconciliation, exact date-range contents, complete CSV field verification, and authenticated-other-UID/outside-path rules remain open. A stale concurrent edit of a synthetic transaction was rejected and the transaction was soft-deleted. Transaction dialog page/dialog overflow checks passed at 320/390/768/1024/1440; Escape closed the dialog and restored focus. These partial live checks do not establish full release readiness.
- Final-gate follow-up (2026-12-10): with owner approval, temporarily changed budget and minimum target, verified dashboard forecast and target state, restored original values and verified after reload; settings history remains. A synthetic custom loan schedule and payment reported its known principal, interest, cash out and consumption correctly. A fixed-payment schedule without per-period allocation remained unknown, consistent with the displayed schedule. Exact report end-date boundaries excluded and included the synthetic payment correctly. Both synthetic plans were cancelled and their payments soft-deleted. A synthetic card purchase was recognized once as consumption without initial cash outflow; a partial statement payment was cash out once; actual rollover preserved cash and consumption and transferred rather than duplicated outstanding liability. The two test statements were permanently deleted newest first with owner confirmation, the test payment and purchase soft-deleted, and the synthetic card archived; no outstanding test liability appeared after reload. No confirmed code defect was found.
- The owner reviewed the four distinct-source duplicate warnings. The prepared CSV was reopened in the application preview with every row selected and its source total unchanged; no import was submitted. Live other-authenticated-UID and authenticated-outside-path rules tests and complete exported CSV field verification remain open. Destructive restore and interrupted restore on the production workspace are explicitly accepted limitations, not passed tests. Build, lint, typecheck and 120/120 automated tests passed; mocks do not substitute for live security checks. No rules publication, push or deployment.

- Owner decision: use the existing live Firebase web configuration in the ignored .env.local, no emulator requirement. Run non-destructive live QA with synthetic uniquely named records only, manual owner login, backup validation and same-snapshot restore preview/no-op; reject conflicting restore previews without writing. Full destructive/empty-destination restore and interrupted real-server retry are explicitly unverified when no isolated target is available; retain mocked coverage and disclose this release limitation. Verify owner/anonymous/other UID/outside path with the published Rules simulator or separately authorized live clients; no real-data overwrite or rules publication for tests. Do not access or disclose environment values.
- Prepared a private, ignored finance-import-ready.csv locally from the original transaction sheet; preserved every row, date and integer-satang amount. Normalized category labels to the existing default expense masters, retained original category/status/source identifiers and trip name in notes/CSV metadata, resolved missing transaction IDs deterministically from unique trip/item IDs, and flagged distinct-source rows with identical fingerprints for explicit review. Source rows with a future date marked paid are represented as pending until actual payment date is confirmed; no invented date or amount. Historic card-labelled tickets are categorized by purpose, not assumed to be a new credit-card bill; confirm actual cash semantics before importing. No source workbook change, live settings change or actual import. Trip names are searchable in the existing ledger notes; no separate trip collection/report added.
- Import suggests exact matching active category names, displays pending totals and allows explicitly marked distinct source records while still rejecting repeated IDs and manual-record fingerprint matches. Actual private file passed local parser/preview validation against seed categories with all rows, unchanged total and unique IDs; temporary test removed. Build/lint/diff check and 120 permanent Vitest tests passed. No live import or restore claim. Do not track the CSV/Excel/backup files in Git; inspect preview against actual workspace before confirmation.

### 16.9 Post-release: test and real account isolation

- Owner reports GitHub Pages deployed and working. Private CSV was refined into more detailed expense categories without changing source amounts, dates, titles or IDs; no financial data recorded here. Owner requests retaining the existing account for QA and authorizing a second account for actual data. Client allowlist, workspace guard and account indicator implemented; UID-scoped cache and existing data paths retained, queries cancelled/cache and dev counters cleared when account changes. No automatic user creation, account migration, new dependency or schema change.
- Configure the new account manually in Firebase Authentication. Local VITE_ALLOWED_UIDS must contain the two exact UIDs separated by a comma. Keep existing VITE_OWNER_UID during migration. The checked-in rules now use membership with the previous authorized UID preserved and a commented slot for the second UID. Replace/uncomment the slot with the new UID, review and publish the actual rules manually; until that happens the new UID has no data access. The environment allowlist is public build metadata and not an authorization boundary. Do not put passwords or credentials in source.
- Initial workflow patch was not applied during the implementation pass; see the follow-up below. Before pushing, configure the repository allowlist variable and verify it matches the reviewed deployed Rules. Test both accounts, identity header, isolation and Rules. No production Firebase changes made by the implementation agent.
- Follow-up: Pages workflow now passes VITE_ALLOWED_UIDS and validates the comma-separated list with VITE_OWNER_UID as a legacy fallback, matching the app's fail-closed syntax; six workflow validator cases passed. Local Firestore Rules list both accounts configured in the local environment; these Rules have not been published, so live authorization remains governed by the existing deployed Rules. Build, lint, typecheck and 128 automated tests passed, including mocked tests; the existing bundle-size warning remains. Manual authentication and live cross-account, account-switch and Rules checks are pending. No personal financial records changed, no import, Rules publication, push or deployment performed.
- Live continuation: both configured accounts signed in manually; header identity changed with the account, and the personal workspace and its settings, Planning and Reports rendered. A synthetic transaction created in the test account appeared there, was absent from the personal transaction view and report, reappeared when switching back, and was soft-deleted and absent after reload. Known test-plan/card markers were absent from the personal views. This demonstrates observed UI isolation and account switching, not an exhaustive comparison of all records or proof of cache internals. Non-destructive server reads under the actually deployed Rules allowed each account's own workspace, denied each account's read of the other workspace and an outside path, and denied anonymous owner-path reads. A separately authenticated unlisted test account was denied reads of its own workspace, a listed workspace and an outside path. These are read checks; write-denial behavior was not exercised against production. Temporary read-only probes were removed. No Rules publication, import, push or deployment was performed.
- Build/TypeScript, ESLint, Git diff check and 128/128 Vitest across 12 files passed, including 5 allowlist and 3 mocked Firestore guard tests. Live Auth, published Rules, account-switch UI and workflow execution are not verified. Existing large-chunk warning persists. No commit/push/deploy by implementation agent.

### 16.10 MVP acceptance & decisions

All five menus working with persistent data, v0.6 journeys preserved excluding demo utilities. Financial rules and security tests pass, minimal import/backup validated, real data protected, GitHub Pages deployed, quota measured and no paid services. Stop adding features once MVP works

Design decisions: React/Vite, Tailwind v4/custom tokens, HashRouter, Fontsource, Standard Firestore, owner UID-only rules, memory-only cache, master singleton docs, canonical transactions, sparse adjustments, client-derived forecast, five phases. Clarifications beyond prototype: explicit rollover, billingMonth anchored by cutoff, Bangkok real dates and concurrent mutation safeguards. Quota targets/schema require validation in development; no production result claimed

### 16.11 Post-release: Trip Master & Trip Insights (2026-12-10)

- Owner approved structured Trip Master, optional trip assignment on expense entry, transaction filter, report panel, and CSV update. No historical data migration; owner will reset account data manually. New singleton `users/{uid}/masters/trips` uses the existing workspace bootstrap/cache/revision pattern. Stable IDs, optional reference date, editable name, archive/unarchive instead of deletion; same-name distinct IDs are supported. No new route, dependency, Firebase rule, index, or collection per trip. Bootstrap adds one document read; assigning a new trip checks the current UID's master in the save transaction (one additional read). Unassigned ordinary expenses retain existing read/write behavior.
- Transactions display/filter by trip ID and support no-trip filter; text search includes trip name; CSV export includes ID/name. Entry form defaults to no trip (including reused entry), permits active trip assignment, retains archived original on edit. Pending settlement/partial payment preserves trip identity; linked payment metadata is retained.
- Reports adds a date-scoped Trip Insights panel, with searchable master selector, all-trip option, settled direct consumption, actual cash out, card purchases, pending expenses, category breakdown and paged details. Selected period is limited to 12 months; year presets load on explicit selection. Report model, forecast, cash logic, satang, and UID-scoped query keys unchanged. Trip panel intentionally excludes linked plan/statement/debt payments and discloses exclusion to avoid double-counting; not a full per-trip debt allocation report. No added read/write for local trip selection, no automatic full-history scan. Archived trips remain reportable.
- Private CSV updated by appending reference date derived per original tripId, preserving existing cells/order; structural check: 540 rows, 24 distinct IDs, 21 distinct names, 17 categories, 513 settled/27 pending, no inconsistent trip metadata. Dates/status/amounts not reinterpreted. Import builds missing trip masters atomically with selected transaction batches; duplicate names remain separate, deterministic import IDs unchanged. Master read per import batch, at most one extra master write in a batch where new trips occur; retry after partial import requires fresh preview/workspace. Categories still need existing active mappings. No actual import or Firebase write performed.
- Backup now includes trips master and validates transaction trip references. Pre-trip backups lack required master and cannot be restored directly into this implementation; retain original backups and previous app version for recovery. No migration or destructive reset added. Do not delete Firebase Auth identities/UID allowlists; owner handles data reset separately after backing up each account.
- QA: 134/134 Vitest in 12 files (6 additional tests for distinct IDs, optional/filter, archive/current-account checks, trip summary semantics, import interruption/retry and backup validation); typecheck, lint and production build passed. Existing large-chunk warning remains. No live authenticated Trip Master/Import UI, cross-account trip writes, or actual usage measurement yet; test with synthetic records in QA account before importing personal data. No commit/push/deploy or Rules change.

### 16.12 Post-release: UI/UX refinement (2026-12-10)

Owner approved all three phases from the read-only UI/UX audit (`handoff/2026-12-10_002_ui-ux-audit.md`). Scope is presentation and interaction only; no new feature, route, data model, Firebase query, dependency or calculation.

- Phase 1 (R1/R3/R2/T1/S1): reset document scroll on pathname changes, preserve position for query-only dialog changes; move existing Reports shortcut near Settings header and use consistent label on Dashboard. Place overall cash and pending summaries before Trip Insights. Separate trip settled consumption amount from all-record count; show cash/card/pending as distinct existing values. Compact ledger filters with search/trip always visible, existing type/status/category/subcategory in a disclosure with active filter count; retain reset/export/filter semantics. Condense mobile ledger summary. Trip Master list collapses by default, retains add action and archive visibility; archive toggle applies at Settings page level.
- Phase 2 (T2/P1/S2/G1): order primary transaction fields before collapsed quick-repeat controls, keep history action. On single-column Planning layouts, overdue remains first, then outstanding-by-type before upcoming rows; retain two-column desktop layout. Use shared DatePicker for optional trip reference date with explicit clear action; format trip labels with existing Thai Gregorian date formatter while retaining ISO source value and searchable ISO option metadata. Increase mobile navigation font size without reducing touch target.
- Phase 3 (D1/R4/V1): use forecast chart bars as single month selector (full label/value via accessible name/title and selected detail); preserve existing 6/12 horizon and signed bars, give selected/focused bar clear state and one scroll region. Show an empty state instead of empty schedule table, improve narrow-screen table spacing/hints and report preset wrapping. Refine spacing/typography using existing tokens; no global redesign.

Validation: automated domain/regression and presentation-date tests, TypeScript, lint, production build; browser visual acceptance remains pending. Codex should verify all five routes at 320/390/768/1024/1440 px against audit IDs, including navigation/Back, collapsed filter state, trip clear/select, keyboard interaction, long values, forecast zero/negative bars, actual card/plan table states where available. Mobile navigation retains four destinations and the add button; Reports is accessed through existing shortcuts rather than adding a new tab. Do not change private data during UI QA; use a separate test account and explicit approval for writes. No commit, push, deployment or Firebase change by the implementation agent.

### 16.13 Post-release: compact ledger and entry defaults (2026-12-11)

Owner approved a focused UX iteration after the previous browser acceptance. Prior responsive review confirmed no document overflow at 320/390 px following the narrow topbar fix; the populated plan-versus-paid report table remains a known QA limitation.

- Transactions ledger uses compact rows: title and signed amount first, date/category and status second on mobile, optional trip/payment/card due/loan/linked metadata below when relevant. Desktop retains columns and category icon; narrow mobile prioritizes text space. Existing edit, delete and planning-link actions are available through one accessible inline row disclosure, expanded one row at a time, with 44 px controls and no new mutation path. Filtering and pagination remain unchanged, collapsed by default. Full text can wrap; amounts, statuses and linked-payment restrictions are preserved.
- Entry editor sorts selectable active trips by reference date descending, undated last, stable name/ID tie-break; original archived trip stays selectable at the end on edit. No-trip option remains first, no implicit trip assignment. ISO search metadata retained; only presentation order changes.
- Fresh income/expense defaults to the active bank transfer master (prefer existing bank ID, then exact Thai transfer name of bank kind); if unavailable, leave method unspecified. Editing and repeat retain the stored/copied method including null. Type changes preserve valid ordinary choices; selecting credit treatment requires explicit card selection, leaving card treatment restores transfer when available. Existing date/status restrictions remain. User can change or clear the default. No new master creation, stored schema change, import change, finance calculation or query.
- Added four focused unit tests for draft defaults, edit/repeat preservation, card transitions and trip order. Browser review should measure representative row heights at 320/390/768/1024/1440, verify text wrapping and action disclosure, check all form paths without writing real data, and compare against prior UI. No new feature or deployment.

### 16.14 Monthly income QA (2026-12-26)

Lint, typecheck, 150/150 tests, production build and preview login passed. Chromium with synthetic data at 320, 390, 768 and 1366px verified monthly input, Enter, paste, date and status changes, skipped months and submitted payload. Mocked Firestore tests covered atomic conflict rejection, editing, deletion and re-entry. No live writes or Firebase usage measurements. Duplicate screening reads the selected category history once per submission. A replacement normally needs two additional transaction reads per month plus three shared configuration reads and one write per month.

### 16.15 Official references

Checked 2026-12-09; verify versions/limits at implementation:
- https://vite.dev/guide/
- https://vite.dev/guide/static-deploy.html
- https://tailwindcss.com/docs/installation/using-vite
- https://firebase.google.com/docs/firestore/pricing
- https://firebase.google.com/docs/firestore/quotas
- https://firebase.google.com/docs/auth/web/password-auth
- https://firebase.google.com/docs/firestore/security/rules-structure
- https://firebase.google.com/docs/firestore/security/rules-conditions
- https://firebase.google.com/docs/firestore/manage-data/enable-offline
- https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults
- https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site

### 16.16 Unified transaction, debt and Pay Later redesign (2026-12-26)

Prompt requirements override earlier product text where they conflict. Main navigation stays Dashboard / Transactions / Planning / Reports / Settings.

- Dashboard is the daily overview: spendable amount, cash base when opening cash is known, remaining committed payments, quick actions for expense, income and Pay Later, upcoming payments linking to Transactions due tab, and about six months of future obligations. Forecast income is never treated as cash already received. If opening cash is unknown, spendable is labeled as an estimate from forecast remaining.
- Transactions is the center for real money events. Entry starts with expense/income. Expense channels are cash/transfer/debit, credit card, and Pay Later. Credit card then offers full purchase, product installment, or cash-advance installment. Ordinary expense keeps the previous short form. Installment and cash-advance forms use `makeSchedule()` and show a live preview. Pay Later opens a multi-month bill editor.
- New treatment `installmentPurchase` records consumption without cash outflow and without adding a card statement estimate. Optional `originPlanId` links the purchase, cash-advance proceeds, down payment or paid-now fee to the installment plan. Payments still use `occurrenceId` / `planId` / `statementId`.
- Cash advance stores `loanProceeds` income for cash actually received. Withheld fees reduce cash in. Principal is not earned income and not ordinary purchase spending. The installment plan is the debt obligation.
- Pay Later monthly bills live in `paylaterBills/{methodId:YYYY-MM}`. Saving replaces the month total; it never appends a second bill. Blank rows do not delete saved bills. Explicit zero is allowed. Updates keep paid history and reject a bill below the paid amount. Fully paid months stay locked unless the user confirms. Provider due day is stored on the existing paylater payment method.
- Transactions tabs: all records, upcoming payments, debts and installments. Payment, statement, adjustment and plan editors are reused. Covered installments remain payable only through the statement.
- Planning is forecast and isolated what-if. Saved scenarios live in `scenarios/{id}` and do not change real transactions, debts, dashboard totals or reports. Conversion opens the matching editor, prefills fields, and requires an explicit save. A converted scenario cannot be converted again.
- Reports keep category, trip, period and cash totals. Installment purchases count once as spending. Pay Later payments are debt cash with unknown category breakdown. Obligations include remaining Pay Later bills.
- Backup includes `paylaterBills` and `scenarios`. Legacy backups without those groups still parse as empty. No destructive migration. Firestore rules stay owner-UID recursive; no new composite index is required because new collections are read by document ID pagination.
- Dashboard metrics: `cashBase` = opening cash + cashIn − cashOut from openingMonth through today, only when opening cash is set and intervening months are loaded; otherwise unknown. `spendable` = cashBase − remaining committed payments this month − remaining living budget when cashBase is known; otherwise forecast remaining, labeled as an estimate. Already paid expenses are not subtracted again.

### 16.17 Finance remediation after independent review (2026-12-26)

- Preview and save share `normalizeOriginForm()` / `originTerms()`. Fixed mode keeps the bank installment amount; purchase or withdrawal principal is stored separately. A 12,000 purchase at 2,100 × 6 saves 12,600, not 72,000.
- Explicit fees are stored independently of schedule rows. Withheld fees reduce cash received once. Paid-now fees create a cash outflow. Financed fees increase 0% repayment. Fixed/custom confirmed amounts do not silently absorb or invent a financing breakdown.
- Remaining principal uses the same payment allocation as reports, including partial payments. Unknown breakdowns stay unknown.
- Scenario conversion uses deterministic IDs and marks the scenario in the same Firestore transaction as the real write. Revision 1 no longer bypasses conflict checks. Converted URLs do not reopen an empty editor.
- Plan edits preserve `originTransactionId`, `feeSettlement` and fee metadata. Backup validation checks both directions of origin links and still accepts legacy records without those fields.
- Card purchase mutations refresh active `planningInputs` so Upcoming Payments is not stale.
- Pay Later paste builds the month sequence first, preserves blank rows, and keeps per-provider drafts. Successful save does not ask about unsaved changes.
- Planning is forecast and what-if only. Real payment, statement and obligation management live on Transactions.

### 16.18 Round 2 corrections (2026-12-26)

- A linked contract or a plan with payment history keeps its original terms on edit. The editor allows the name, provider label and notes to change. The repository also protects the terms, category and method. A withheld or paid-now fee cannot become a financed charge on rename.
- The form, preview and scenario use the same normalized schedule. A fixed payment must be explicit. Saved custom schedules reopen from the entered text or stored rows. The scenario editor omits unused optional fields and validates the payload before a write.
- The comparison uses monthly surplus plus financing for net cash flow. Target checks use surplus alone. The cumulative column sums changes in monthly net cash flow. Future loan proceeds enter the disbursement month once.
- The settlement quote covers outstanding installments due today or earlier and installments due on or after settlement. Intervening payments remain scheduled. Partial payments are retained. Covered installments stay on their statements. The quote plus fees is excluded from ordinary living-budget usage.
- Saving a scenario returns its new revision for the cache. Real income and its scenario conversion marker share one Firestore transaction. Other supported conversions use the planning transaction. Settlement remains simulation-only.
- Transactions includes paid history by due month, planned income, and edit/delete actions on eligible statements. Pay Later links open from the URL and allow provider selection. Saving only the current provider requires confirmation before discarding another provider's unsaved work.

### 16.19 K PLUS and Krungthai NEXT slip entry (2026-12-27)

- Transactions accepts up to 10 full K PLUS or Krungthai NEXT images (JPEG, PNG, WebP, 15 MB each) via file, camera, drop or paste. Decode one image at a time on the client. Lazy-load jsQR, Tesseract.js worker, LSTM core and Thai/English data from this deployment. Keep images, raw OCR, QR payloads and raw references out of Firestore, logs and persistent browser storage. Only the editable entry title may retain the payee name.
- Prioritize reviewing the amount and date. Read fees separately and never add them automatically. Use integer satang. Self transfers are skipped. A name match is a hint only. A suspected debt payment requires explicit bill selection or confirmation of a different type. Route payments through commitPlanning, ordinary entries through saveEntry. Linking an existing settled row only adds metadata, never settles an unpaid bill.
- Retry a failed read from the same image while the dialog is open. When OCR misses the amount or date, retry only the missing fields with a larger crop rendering. Check a wider timestamp region for missing dates and accept recognized month names with or without OCR punctuation and trailing time. Keep manually edited values and leave any field OCR still misses available for manual entry.
- The transaction title field in slip review and manual entry supports free text, clearing the field, and selecting a recent title from settled transactions of the same type. Opening the list can load the previous month. Choosing a title leaves the other form fields editable.
- Validate the supported mini QR envelope, bank 004 or 006, lengths and checksum. It cannot verify authenticity. If QR is absent require manual reference confirmation. Check same date and amount against live entries before confirming each slip. A different reference alone cannot rule out a previous manual entry.
- Optional transaction fields slipHash and slipTime (HH:mm). Reserve users/{uid}/slipReferences/{slipHash} with transactionId in the same transaction as the write. The hash uses SHA-256 over the prefix slip-v1:004: for K PLUS or slip-v1:006: for Krungthai NEXT followed by the uppercase reference including leading zeroes. Verify the checksum before changing case. KTB transfer slips use a separate 981px layout. A partially masked sender with a matching name prefix and recognized destination bank suggests skipping a self transfer. The user can correct this suggestion. Never persist masked account digits. Soft deletes retain the reservation. Backup includes the metadata on transactions, restore recreates reservations atomically for restored rows. No migration for older entries.
