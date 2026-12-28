# WHRMK69 Local Business Data Rule

Treat real customer, supplier, product, stock, and shipment data in this repository as **local-only** unless explicitly approved for publication.

## Keep Local (Do NOT Commit / Push / Publish)

- Real customer/brand names, contacts, phone numbers, addresses, and customer-specific product mappings.
- Real product identifiers (`sku`, `alt_codes`, `barcode`) tied to confidential customer orders or shipments.
- Document numbers and line details (`PO`, `INV`, `RCV`, `IN`, `OUT`, `TRF`, `ADJ`, `DC`, `WH`).
- Live stock balances, `LOT` / `ANA` values, transaction ledger extracts, and audit logs.
- Local databases, secrets, media uploads, spreadsheets, PDFs, CSV exports, and screenshots (`backend/whrmk.db`, `backend/.env`, `backend/uploads/`, `work/`, `exports/`, `*.xlsx`, `*.xls`, `*.csv`).

## Required Handling

1. Store approved local working references in ignored files (e.g., `work/`, `exports/`, or `local-*.md`) — never embed real customer rows or secrets inside tracked source files, skills, examples, or docs.
2. Shared skills and code may describe rules, schemas, and workflows using synthetic examples only.
3. Before staging or pushing to GitHub, inspect:
   - `git status --short`
   - `git diff --cached --name-only`
   - `git diff --cached`
4. Confirm local data files are ignored with `git check-ignore -v <path>` and are absent from the Git index.
5. Do not bypass `.gitignore` with `git add -f`. If sensitive data is ever tracked accidentally, remove it from the index/history before pushing.
