// Writes phones.sql: the brand rows of the mobile shop catalog. Run: node supabase/seed/phones.mjs
// No MRP on purpose (phone prices change every month): the shop types its own price.
import { writeFileSync } from 'node:fs'
import { ON_SALE, KEYPAD, KEYPAD_TYPE } from '../../src/phones.js'
const q = (s) => `'${s.replace(/'/g, "''")}'`
const ITEMS = {
  'Covers & Guards': '🛡️: Screen Guard, Lens Guard, Mobile Back Skin, Waterproof Mobile Pouch',
  'Chargers & Cables': '🔌: Mobile Charger with Cable, Charger Adapter, Dual Port Charger, Wireless Charger, Magnetic Wireless Charger, Keypad Phone Charger, Micro USB Cable, C to C Cable, C to Lightning Cable, 3 in 1 Charging Cable, Aux Cable, HDMI Cable, OTG Adapter, Type C to 3.5mm Connector, Cable Protector',
  Earphones: '🎧: Type C Earphones, Lightning Earphones, Bluetooth Headphones, Wired Headphones, Gaming Headphones, Single Ear Bluetooth Headset, Earbuds Case Cover, Ear Tips',
  Speakers: '🔊: Bluetooth Speaker, Mini Bluetooth Speaker, Party Speaker, Soundbar, Karaoke Mic Speaker',
  'Power Banks': '🔋: Power Bank 5000 mAh, Power Bank 27000 mAh, Magnetic Power Bank',
  'Memory & Storage': '💾: Memory Card 16 GB, Memory Card 32 GB, Memory Card 128 GB, Memory Card 256 GB, Memory Card 512 GB, Pen Drive 16 GB, Pen Drive 32 GB, Pen Drive 64 GB, Pen Drive 128 GB, Type C Pen Drive 64 GB, Type C Pen Drive 128 GB, Card Reader',
  'Watches & Bands': '⌚: Kids Smart Watch, Fitness Band, Watch Strap, Smart Watch Charger',
  Accessories: '📎: Car Phone Holder, Bike Phone Holder, Ring Holder, Phone Grip, Tripod Stand, Ring Light, Gimbal, Wireless Collar Mic, Mobile Cooling Fan, Gaming Triggers, Stylus Pen, Phone Lanyard, SIM Ejector Pin, Bluetooth Tracker Tag, Mobile Battery',
  Electronics: '💡: Tablet, Wireless Mouse, Wired Mouse, Keyboard, Wi-Fi Router, Wi-Fi Dongle, Wi-Fi CCTV Camera, Android TV Stick, Trimmer, LED Torch, Emergency Light, FM Radio, USB Fan, Smart Bulb, Extension Board, Calculator',
}
const items = Object.entries(ITEMS).flatMap(([type, t]) => { const [emoji, l] = t.split(': '); return l.split(', ').map((name) => `('mobile', ${q(type)}, ${q(name)}, '1 pc', '${emoji}', 100, true, 'phones-2026-12')`) })
const rows = [...items, ...[...ON_SALE, [KEYPAD_TYPE, KEYPAD]].flatMap(([type, l]) => l.map((name, i) => `('mobile', ${q(type)}, ${q(name)}, '1 pc', '📱', ${10 + i}, true, 'phones-2026-12')`))]
writeFileSync(new URL('./phones.sql', import.meta.url), `insert into public.master_products (category_id, type, name, unit, emoji, sort, curated, source) values\n${rows.join(',\n')}\non conflict do nothing;\n`)
console.log(rows.length)
