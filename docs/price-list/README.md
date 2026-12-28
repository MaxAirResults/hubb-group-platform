# Price list CSV

One row per item. Fill prices in pounds ex VAT, e.g. `85.00`. Leave `price_ex_vat` blank if you do not know it yet: the item imports as "to price" and cannot go on a quote until an admin prices it.

| column | what to put |
|---|---|
| category | One of: Damp proofing, Mould treatment, Ventilation, Timber, Plastering and making good, Insulation, External works, Other. New names create a new category. |
| code | Short code, optional, unique if given (e.g. DP-01). Rows with a code update that item on re-import. |
| name | What the customer sees on the quote. |
| description | Plain-English one-liner shown under the name. |
| unit | each, linear metre, square metre, day, fixed |
| price_ex_vat | Pounds ex VAT. Blank = to price. |
| vat_rate | 20, 5 or 0. Blank = 20. |
| minimum_charge | Pounds ex VAT. The line never totals less than this. Blank = none. |
| included | What the price covers. |
| not_included | What it does not cover. |
| guarantee | e.g. "10 years, insurance-backed available". |
| cost_price | Pounds ex VAT, admins only. Never shown to surveyors or customers. |
| notes | Internal notes, optional. |
| active | yes or no. |

The 12 rows with prices are the items already in the old survey app at their current prices. Nothing else has a price.
