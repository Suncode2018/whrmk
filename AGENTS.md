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

---

## Core Engineering & Fast-Verify Rules (Always-On · Tier 0)

1. **LEAN Skill Budget (3-Tier Routing):** Load only **0–2** focused skills matching the current task (max **3** for major multi-layer features). Never load unrelated domain skills.
   - Planning / Architecture / SDLC → `whrmk-lean-secure-design`
   - UI colors / Themes (`Light/Blue/Dark`) / `orange-500` pins / `.owui-*` / Sidebar → `whrmk-brand`
   - Models / Migrations / Indexes / PostgreSQL → `whrmk-database-design`
   - Stock ledger / Inbound / `DAMAGE` guard / Expired-lot / `qty_decimals` → `whrmk-stock-safety`
   - Production Plans / Dummy PO-SO / Progress / Over-Plan FG → `whrmk-production-plan`
   - Search history (`useSearchHistory` / `SearchHistoryDropdown`) → `whrmk-search-history`
   - `/pda/*` / `PdaLayout` / `deviceMode.ts` / `scanParser.ts` / `scan-resolve` → `whrmk-eob-pda`
   - Auth / JWT / Google Login / RBAC / CORS / Punycode / CSP / Audit / CSV / Prod → `whrmk-security`
2. **Fast Hands-Free Verify (Default):** After code edits, run automated checks only:
   - Backend: `py_compile`, duplicate-route + escaped `.ilike()` audit, isolated in-memory SQLite (`StaticPool`) E2E (**never touch `backend/whrmk.db`**), read-only live `401` check when relevant.
   - Frontend: XSS static scan (`0` hits), relevant unit check, `npm.cmd --prefix c:\code\whrmk\frontend run build` (`exit code 0`).
   - Do **NOT** invoke `browser` subagent / `chrome_devtools` MCP automatically unless the user explicitly asks to preview or test in the browser.
3. **Low-Friction Delivery:** Batch independent reads/edits/checks in parallel; never spawn competing `uvicorn`/`vite` daemons; never run `git commit` or `git push` (output a single-line `cmd` command with `&&` and `git --no-pager diff --cached --name-only`).
4. **Hard Guardrails:** Zero XSS (`dangerouslySetInnerHTML`/`innerHTML`/`eval(`); server-side RBAC on every route (`require_permission`/`require_admin`); escape `%`, `_`, `\` in `.ilike(..., escape="\\")`; export CSV only via `exportToCsv()`; mutate `stock_balances` only through `stock_service.py`; never read/print `backend/.env`; display **`PK`** (not `PKG`) in UI.
