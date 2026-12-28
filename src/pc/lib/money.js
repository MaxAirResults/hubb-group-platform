// Currency + quote total helpers.

export function formatGBP(n) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
  }).format(Number(n) || 0)
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

export function lineTotal(line) {
  return round2((Number(line.quantity) || 0) * (Number(line.unit_price) || 0))
}

// Value of the remedial works actually paid for, ex VAT — the base for the
// surveyor's commission. Excludes the Insurance-Backed Guarantee, but the
// 50% survey-fee credit stays in (it's a discount on the works, so it reduces
// what the customer paid and therefore the commission base).
export function worksValueExVat(lines) {
  return round2(
    (lines || [])
      .filter((l) => !l.is_ibg)
      .reduce((s, l) => s + lineTotal(l), 0)
  )
}

export function computeTotals(lines, vatRate = 20) {
  const subtotal = round2(lines.reduce((sum, l) => sum + lineTotal(l), 0))
  const vat_amount = round2((subtotal * (Number(vatRate) || 0)) / 100)
  const total_inc_vat = round2(subtotal + vat_amount)
  return { subtotal, vat_amount, total_inc_vat }
}

// Pretty category labels for the pricing library.
export function categoryLabel(cat) {
  return (cat || '')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

export const UNITS = [
  { value: 'each', label: 'each' },
  { value: 'm2', label: 'm²' },
  { value: 'm', label: 'm' },
  { value: 'day', label: 'day' },
  { value: 'fixed', label: 'fixed' },
  { value: 'hr', label: 'hr' },
]
