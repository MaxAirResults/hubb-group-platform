# December import: things for the office to check

The December GHL invoices (51 of them, £86,584 invoiced, £74,500 already paid) were imported into the app on the night of 29 Dec 2026
with **every engineer pay line held**. Nothing becomes payable until someone confirms who did each day.

How to release pay: open the job in the app, Time & costs tab, correct the engineer or split the day between two engineers,
then release the held pay. Days flagged "looks like two engineers" had 13 to 44 hours invoiced on one date: that is two or more
people, and the import had no way to know who the second was.

Materials lines on GHL invoices were imported as invoice lines but **not** as engineer materials reimbursement (no cost receipt).
If an engineer bought the materials, add the receipt on the visit and the reimbursement follows.

## Flagged items
- LD-2026-0083 Michael Mark: £50.00 materials on GHL 000670 - no cost receipt, so no materials reimbursement in pay
- GHL 000674 Gary Barham 2026-12-02: 13 hr in one day looks like two engineers - all pay goes to Dean unless split in scripts/backfill-engineers.json
- GHL 000675 Gary Barham 2026-12-03: 15.5 hr in one day looks like two engineers - all pay goes to Dean unless split in scripts/backfill-engineers.json
- LD-2026-0092 Gary Barham: £400.00 materials on GHL 000675 - no cost receipt, so no materials reimbursement in pay
- GHL 000676 Colin Jones 2026-12-03: 16.5 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0024 Colin Jones: £300.00 materials on GHL 000676 - no cost receipt, so no materials reimbursement in pay
- GHL 000677 Vick Stringer 2026-12-04: 27 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0093 Vick Stringer: £1000.00 materials on GHL 000677 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0092 Gary Barham: £300.00 materials on GHL 000679 - no cost receipt, so no materials reimbursement in pay
- GHL 000680 Helen Hogan 2026-12-04: 12 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0097 Helen Hogan: £50.00 materials on GHL 000680 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0096 Marianne Michelle: £150.00 materials on GHL 000683 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0095 Matt Trott: £50.00 materials on GHL 000685 - no cost receipt, so no materials reimbursement in pay
- GHL 000686 Jodie Miller 2026-12-08: 60 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0039 Jodie Miller: £1400.00 materials on GHL 000686 - no cost receipt, so no materials reimbursement in pay
- GHL 000687 Susan King 2026-12-08: 11.5 hr in one day looks like two engineers - all pay goes to Ali unless split in scripts/backfill-engineers.json
- GHL 000688 Helen Hogan 2026-12-08: 16 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0097 Helen Hogan: £200.00 materials on GHL 000688 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0102 Andy Hill: £50.00 materials on GHL 000689 - Andy Hill - no cost receipt, so no materials reimbursement in pay
- LD-2026-0106 Marcia Tennant: £50.00 materials on GHL 000693 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0070 Lester Allen: £697.00 materials on GHL 000694 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0080 Keith Holmes: £200.00 materials on GHL 000697 - no cost receipt, so no materials reimbursement in pay
- GHL 000700 Vick Stringer 2026-12-14: 16 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0110 David Tinkler: £25.00 materials on GHL 000702 - no cost receipt, so no materials reimbursement in pay
- GHL 000703 Marcia Tennant 2026-12-15: 11 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0106 Marcia Tennant: £100.00 materials on GHL 000703 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0104 Kayee Lee: £50.00 materials on GHL 000704 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0116 Hayley Hubbard: £20.00 materials on GHL 000708 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0119 Mabeen Afzal: £50.00 materials on GHL 000710 - no cost receipt, so no materials reimbursement in pay
- GHL 000711 Laura Cooper 2026-12-17: 13.5 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0115 Laura Cooper: £50.00 materials on GHL 000711 - no cost receipt, so no materials reimbursement in pay
- GHL 000714 Laura Cooper 2026-12-18: 13 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0115 Laura Cooper: £150.00 materials on GHL 000714 - no cost receipt, so no materials reimbursement in pay
- GHL 000715 Karen Hockney 2026-12-19: 15 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0100 Karen Hockney: £150.00 materials on GHL 000715 - no cost receipt, so no materials reimbursement in pay
- NEW Lindsay Chopping: £150.00 materials on GHL 000716 - no cost receipt, so no materials reimbursement in pay
- LD-2026-0135 Oliver Parsons: £50.00 materials on GHL 000717 - no cost receipt, so no materials reimbursement in pay
- GHL 000718 Mark Pamphilon 2026-12-21: engineer unknown - add to scripts/backfill-engineers.json
- GHL 000719 Luke Matthews 2026-12-21: 14 hr in one day looks like two engineers - all pay goes to Luke unless split in scripts/backfill-engineers.json
- LD-2026-0118 Luke Matthews: £250.00 materials on GHL 000719 - no cost receipt, so no materials reimbursement in pay
- GHL 000721 Oliver Parsons 2026-12-22: 14 hr in one day looks like two engineers - all pay goes to Ali unless split in scripts/backfill-engineers.json
- GHL 000722 Oliver Parsons 2026-12-23: 13 hr in one day looks like two engineers - all pay goes to Ali unless split in scripts/backfill-engineers.json
- LD-2026-0135 Oliver Parsons: £200.00 materials on GHL 000722 - no cost receipt, so no materials reimbursement in pay
- NEW Sheila Cooper: £99.99 materials on GHL 000724 - no cost receipt, so no materials reimbursement in pay
- 
- Nothing written. Run with --apply to do it.

## Two past bookings with no GHL invoice
- LD-2026-0137 Adam Stephenson, 22 Dec, Arron
- LD-2026-0138 Paul Martin, 23 Dec, unassigned

Decide: close with a reason (Close job button) or the invoice is missing in GHL.
