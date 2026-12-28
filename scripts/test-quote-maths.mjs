// Checks the quote maths the generator and the database must agree on:
// minimum charges, per-line VAT rounding, deposit and balance. Run: node scripts/test-quote-maths.mjs
import { lineTotalPence, totalsPence, toPence } from '../src/pc/lib/pricelist.js'
let fails = 0
const eq = (name, got, want) => { const ok = got === want; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got}${ok ? '' : ` (wanted ${want})`}`) }

eq('qty 3 × £85 = £255.00', lineTotalPence({ quantity: 3, unit_price: 85 }), 25500)
eq('qty 0.5 × £85 = £42.50', lineTotalPence({ quantity: 0.5, unit_price: 85 }), 4250)
eq('minimum charge wins: 1 × £85 with min £300 = £300', lineTotalPence({ quantity: 1, unit_price: 85, min_charge: 300 }), 30000)
eq('minimum charge beaten: 5 × £85 with min £300 = £425', lineTotalPence({ quantity: 5, unit_price: 85, min_charge: 300 }), 42500)
eq('3dp price rounds to 2dp first like the database: 3 × £33.335 → 3 × £33.34 = £100.02', lineTotalPence({ quantity: 3, unit_price: 33.335 }), 10002)
eq('toPence avoids float drift: £0.29 → 29', toPence(0.29), 29)
eq('toPence £1.005 → 101 (half up)', toPence(1.005), 101)

const lines = [
  { quantity: 2, unit_price: 85, vat_rate: 20 },          // 170.00, VAT 34.00
  { quantity: 1, unit_price: 350, min_charge: 400, vat_rate: 20 }, // 400.00, VAT 80.00
  { quantity: 1, unit_price: 100.33, vat_rate: 5 },       // 100.33, VAT 5.0165 → 5.02
  { quantity: 1, unit_price: 0, office_to_price: true },  // 0
]
const t = totalsPence(lines, 20)
eq('subtotal £670.33', t.subtotal, 67033)
eq('VAT per line summed £119.02', t.vat, 11902)
eq('total £789.35', t.total, 78935)
eq('deposit 20% £157.87', t.deposit, 15787)
eq('balance £631.48', t.balance, 63148)
eq('deposit + balance = total', t.deposit + t.balance, t.total)
const t25 = totalsPence(lines, 25)
eq('deposit 25% £197.34', t25.deposit, 19734)
eq('empty quote is zero', totalsPence([], 20).total, 0)
console.log(fails ? `\n${fails} failing` : '\nall good')
process.exit(fails ? 1 : 0)
