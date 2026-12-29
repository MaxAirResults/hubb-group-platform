# Price list CSV

Office → Property Care → Price list → Import CSV. Matched by `code`, or by name + category. Every change is in History.

The app shows every price **inc VAT** (as the surveyors' sheet does) but the CSV holds **ex VAT** figures, the same as Xero.
Inc VAT ÷ 1.2 = ex VAT.

| column | meaning |
|---|---|
| category | section name as on the sheet, e.g. `3. Rising damp and plastering` (new names create a category) |
| code | short code, e.g. D1. Keeps re-imports matched to the same item |
| name | the job, as the customer sees it |
| description | small print under the name on the sheet |
| unit | each, room, m, m2, day, week, hour, fixed |
| price_ex_vat | the PRICE. Blank = "call office" (goes on a quote as Office to price) |
| covers_qty | how many units the PRICE covers (8 metres, 1 room, 10 m²). Blank = plain per-unit price |
| extra_ex_vat | EACH EXTRA per unit over covers_qty |
| minimum_charge | only for plain per-unit items without covers_qty |
| lowest_price_ex_vat, lowest_extra_ex_vat | the grey "lowest" columns. Office only, never shown to surveyors or customers |
| cost_price | office only |
| notes | `No discount` marks a fixed, non-negotiable item |
| active | yes / no (no = hidden from the sheet and the quote generator) |

Line maths: with covers_qty, total = price + (quantity − covers_qty) × extra. Without, total = quantity × price, never under minimum_charge.
