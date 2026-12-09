# Acceleret Portfolio — by Business Problem

> Source material for the outreach bot. Claude picks 1–2 entries from here that match a
> LinkedIn post's requirement and cites them by **problem solved and outcome**, not by tech.
> Acceleret is not tied to any stack: we solve business problems through code.

Compiled 2026-12-09 from the project folders in `Desktop\Kaam kaaj` (knowledge bases and READMEs).

> ⚠️ Needs verification before the bot uses an entry publicly:
> - **Can we name the client?** Entries marked `name: confirm` might be under NDA or might not want to be named.
> - **Ownership:** for DaWedding and Hotel Nexus, the docs refer to a separate product owner.
> - **Status:** "in progress", "pilot" and "prototype" items must not be described as finished.

---

## 1. Leads, sales and operations scattered across spreadsheets and WhatsApp → custom CRMs

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **Kliently** | Travel agencies were juggling leads, quotes, bookings and visas in sheets and chats. Built one CRM that many agencies use, each with its own account: leads to bookings, visa tracking, AI trip planner, WhatsApp built in, plus a desktop app. | Live SaaS | kliently.in | Yes (our product) |
| **Tramily CRM** | A B2B air-ticketing company ran queries, inventory, dockets and accounts on scattered tools. Rebuilt everything as one operations CRM with reporting and reminders. | Live (temporary URL) | — | confirm |
| **Masti Tours CRM** | A consumer travel agency handled visa, holiday, hotel, insurance and ticket enquiries by hand. Built a CRM with follow-ups, invoices, reports, automatic WhatsApp updates and a phone screen for field staff. | In progress; go-live 1 Jan 2027 | — | confirm |

## 2. Reaching and selling to customers on WhatsApp

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **Narmada Essence WhatsApp suite** | A fragrance brand wanted to market and sell over WhatsApp. Built broadcasts, a product catalogue, a shared chat inbox and a smart FAQ bot on the official WhatsApp API. | Live | — | confirm |
| **Sauda2Sale** | Fabric wholesalers took orders over scattered calls and chats. Built a branded buyer app for each wholesaler; buyers order through WhatsApp and every order is recorded automatically. | Live (first client: Risha Creation) | sauda2sale.vercel.app | confirm |
| **Acceleret Broadcast** | Needed self-hosted WhatsApp campaigns: segments, scheduled sends, delivery tracking, opt-out handling and a reply inbox. | Built, not deployed | — | Yes (our product) |

## 3. Staff doing repetitive work on portals and spreadsheets → automation

| Project | Problem → outcome | Status | Name client? |
|---|---|---|---|
| **Air Suvidha automation** | Staff filed government self-declarations one passenger at a time. Now one spreadsheet files them all: OTPs are read from Gmail and nothing is submitted twice. | Live (internal) | Yes |
| **Tramily Inventory fare checker** | Staff checked live fares by hand for every flight in inventory. A desktop app now checks them and writes only verified fares into the team's Google Sheet. | Live | confirm |
| **PNR Lookup Tool** | Passenger records lived in a fragile spreadsheet. Moved them to a web app with search, editing, an audit trail of who changed what, and airline workbook import/export. | Live | confirm |
| **IndiGo group request automation** | Group fare requests were typed into the airline portal by hand. Proved they can be generated from a spreadsheet. | POC | confirm |

## 4. Missing price drops and fare changes → monitoring and alerts

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **Tramily Fare Monitor** | An airline pre-purchase desk was missing fares that hit its buy price. Built a fleet of 16 bots watching exact fares across sites, with a shared dashboard and Telegram alerts. Started as a POC, now runs in production. | Live | — | confirm |
| **Akasa fare monitors** | Desktop apps that watch public and group-portal fares and alert by desktop notification, email or Telegram when price rules match. | Built | — | Yes |

## 5. Not knowing what stock is where → inventory systems

| Project | Problem → outcome | Status | Name client? |
|---|---|---|---|
| **Narmada Essence Inventory** | A fragrance distributor lost track of 48+ products across sellers, rentals and damage. Built daily checkout, sales and stock tracking with dashboards. | Live | confirm |
| **Hotel Nexus** | Travel agencies couldn't share unsold hotel room blocks. Built a closed B2B exchange where agencies list and book each other's stock and run their own member sites. | Pilot | confirm (ownership) |

## 6. Running a team → internal ops tools

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **Acceleret Hub** | End-of-day reports, tasks, tickets, attendance, leave and payroll were spread across apps. Built one platform where any company can sign up and bring its team. | Live | hub.acceleret.com | Yes (our product) |
| **Lunch Slot** | An office kept running into lunch-room clashes. Built a no-login slot booker. | Live | — | Yes |

## 7. Communities, events and members → apps and portals

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **DaWedding** | Wedding guests needed one private space per wedding. Built native iPhone and Android apps with feed, stories, reels, chat, games and a Bride-side vs Groom-side leaderboard. | Live | daweddingapp.com | confirm (ownership) |
| **TL EventSphere** | A travel company ran events with manual registrations. Built a white-label event platform: event website with registration (including visa), guest app, operations portal and client portal. | Built | — | confirm |
| **Travel Nexus Portal** | A travel-trade network managed members, renewals, event registrations and exhibitors by hand. Built a mobile-first member and admin portal with a leaderboard programme. | Live | portal.thetravelnexus.in | confirm |
| **Ask BNI** | BNI chapter members lost track of each other's weekly "asks". Built a mobile app to post asks, offer help and track which asks were fulfilled, with push notifications. | Live | askbni.vercel.app | confirm |

## 8. Selling online, taking payments, partner commissions

| Project | Problem → outcome | Status | Link | Name client? |
|---|---|---|---|---|
| **Salt and Glitz** | A silver-gifting brand sells through referral partners. Built its store with a partner dashboard, commissions, payouts, invoices, Razorpay payments, and English and Hindi. | Built; hosting pending | — | confirm |
| **Yog Sakshi** | A live online yoga business needed enrolment and payments. Built a site with checkout, pricing, coupons and a CMS. | Live | yogsakshi.com | confirm |

## 9. No online presence that brings enquiries → business websites

| Project | Problem → outcome | Status | Link |
|---|---|---|---|
| **AK Sales** | Commercial kitchen equipment manufacturer: product catalogue, blog and admin panel. | Live | aksales.in |
| **Mahalaxmi Realty** | Property listings, enquiries and blog for a real-estate advisor. | Live | mahalaxmi.associates |
| **Teralease** | Industrial and commercial property leasing: listings, pricing and admin. | Live | teralease.com |
| **Bueno Travels** | A one-page travel agency site built to drive calls and WhatsApp enquiries. | Live | buenotravels.in |
| **Revion Renewables** | Investor-facing site for a solar hardware startup. | Built | — |
| **Bharat Raj Carriers** | Logistics company website and company profile. | Built | — |

## 10. AI and computer vision for real-world work

| Project | Problem → outcome | Status | Name client? |
|---|---|---|---|
| **PhysioAssist** | A physio clinic couldn't supervise every exercise rep. A webcam now tracks the patient, counts reps, checks joint angles, gives voice feedback in English or Hindi and prints session reports. It works offline. | Built | confirm |

## 11. Rescue and recovery

| Project | Problem → outcome | Status | Name client? |
|---|---|---|---|
| **trademarkkaro.com recovery** | A business website had been down for 31 days after a hack. We cleaned out the intruders and recovered 8,057 of 8,060 settings. | Delivered | confirm |

## 12. Marketing infrastructure

| Project | Problem → outcome | Status |
|---|---|---|
| **Email outreach stack** | Low-cost, self-hosted email campaigns: Amazon SES for sending, Listmonk for lists, campaigns and unsubscribes. | Set up (internal) |

---

## Not to cite
- **SEO Vault**: reference material, and the sample proposal in it belongs to another company.
- **Calendly clone**: an internal clone of an existing product, not client work.
- **TechGeekz, Kesari Export, Nitya Travels, Trademark ERP proposal, Kampvtltd**: brand assets, proposals or a coming-soon page only; nothing delivered to show.
- **Indigo bot**: its README marks it as personal use.
- Any phone numbers, credentials or client personal data found in project folders.
