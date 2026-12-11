# Finch Personal Finance & Expense Dashboard — Complete Functionality Guide

Finch is an offline-first personal finance dashboard built with React, TypeScript, Vite, Dexie (IndexedDB), Recharts, and an optional Node.js + SQLite sync backend (`server/`).

---

## 1. Workspace Navigation
The left sidebar provides direct access to eight sections:
- **Overview** — Visual financial snapshot, trend chart, dynamic tiles, person balances, split-wise report, and category breakdown.
- **Transactions** — Searchable, period-filtered transaction ledger ordered by date and entry time descending (most recently entered first). Pending Receivables are included here only after they are marked **Paid**.
- **Pending Receivables** — Dedicated workspace to add, edit, delete, and mark off-balance receivable transactions as **Paid** (once paid, they move out of this list and into **Transactions**).
- **Accounts & cards** — Manage bank accounts, debit cards, credit cards, cash, wallets, and custom account types.
- **Recurring payments** — Schedule monthly recurring bills/payments with `Paid` and `Writeoff` transaction syncing.
- **Reports** — Split balance summaries and monthly cash flow breakdown.
- **Group splits** — Shared bill splitter with GST calculation, participant tracking, receipt photos, and settlement syncing.
- **Settings** — Currency, budget, alert threshold, privacy masking (`Private`), local auto-backup/restore, cloud SQLite sync, and Markdown documentation download.

---

## 2. Overview Dashboard & Tiles

### Overview Period Filtering
Switch between:
- `Today`, `Yesterday`, `This week`, `Last week`, `This month` *(default)*, `Last month`, and `Custom` (`From` / `To` date pickers).

### Alerts & Spending Trend
- **Spending activity**: 14-day daily expense area chart positioned at the top of Overview.
- **Alert strip**: Contextual alerts when monthly spending reaches 80% of budget, recurring payments are due within 7 days, unusual category spikes occur, or transactions exceed your large-expense threshold.

### Dynamic Tiles & Zero-Value Hiding
All Overview tiles automatically **hide when every monetary amount field (or count for transaction count) on the tile equals `0`**, displaying only tiles with at least one non-zero value:
- **Spent `<period>`**: Total expenses for the selected period alongside `Budget / Spent <period>` and transaction count. Clicking opens the expense drill-down modal.
- **Account & Card Tiles**: Shown for each configured account whose `Tile` checkbox is enabled and whose metrics are non-zero. Displays `Balance`, `Available`, `Spent`, and `Txns`.
  - **Credit Card Bill Due (`< 5 days`)**: Highlights cards due within 5 days with a pulsing badge, editable `Pay` amount (defaults to total spent), and a `Paid` checkbox that creates an expense on `ICICI_SalaryAccount` and a corresponding income payment on the credit card (or reverses both on uncheck).
- **Transactions `<period>`**: Total transaction count for the period; click to drill down.
- **Unplanned Expenses (`Extra`)**: Highlighted tile summing transactions marked `Extra`; click to inspect unplanned items.
- **Pending Receivables (Off-Balance)**: Distinct blue-tinted tile summing unpaid transactions marked `Receivable (off-balance)`; click to open the list and mark received payments as `Paid`.
- **Next upcoming payment**: Shows the earliest unpaid recurring payment for the current month (hidden automatically once all recurring items are settled/written off).
- **Amounts you owe people** & **Amount they owe me**: Aggregate split and personal balances (`Balance`, `Available`, `Spent`, `Txns`).
- **Manual Overview Tiles**: Create, edit, delete, and reorder custom summary tiles (`Add / edit tiles`, `Move tiles` via drag-and-drop or arrow buttons).

### Person-wise Balances & One-Click Settlement
- Automatically creates a tile per person with non-zero balances or writeoffs, sorted by **highest `I owe` amount first** (`I owe` in red, `They owe` in green, plus `Available`, `Spent`, `Balance`, `Writeoff`, and `Txns`).
- Clicking a person's tile opens **only that selected person's transactions** (group split bills they belong to, their own split settlements/writeoffs, and their personal entries).
- **Settle** button (shown when `I owe > 0` or `They owe > 0`): Opens the **Settle** modal supporting full or partial (`50%` / custom amount) settlements in either direction (`I paid <person>` or `<person> paid me`), account selection, and payment method selection. Allocates against unsettled group split shares first and records any remainder against personal balance.

### Split-wise Report & Where It Goes
- **Split-wise report**: One tile per active/non-zero split group showing bill total (`Available`), `Spent` (settled), `Balance` (still owed), and `Txns`; click to drill down.
- **Where it goes**: Dynamic category tiles for the selected period showing category spend, percentage share, transaction count, and category limit (if set).
- **Merchant wise & Payment method**: Dynamic breakdown tile sections at the bottom of Overview that automatically create new tiles whenever a transaction introduces a new merchant or payment method; supports period filtering, drill-down, and **Settings → Private** (`******`) masking.

---

## 3. Transactions & Batch Entry

### Add / Edit Transactions Modal
- Supports multi-row batch entry (`＋ Add row`, `Remove row`) and editing existing transactions while keeping their ID and creation timestamp.
- **Row Columns**:
  - `Date`, `Type` *(creatable combobox: `Expenses`, `Income`, `Transfer`, `Refund`, plus Add / Edit / Delete custom types)*, `Person`, `Amount`, `Category`, `Payment method`, `Merchant`, `Account / card`, `Comments`, `Extra` *(unplanned flag)*, `Receivable` *(off-balance flag)*, `Refund from / To`, and `Split group`.
- **Creatable Comboboxes**: Dropdowns across the app (`Category`, `Payment method`, `Merchant`, `Account / card`, `Person`, `Currency`, `Type`, and account `Type`) support `＋ Create new value…` and `Manage saved values…` (`Edit` / `Delete`).

### Transaction Ledger & Actions
- Sorted in **descending date and entry time** order (last entered first).
- Interactive inline toggles (both in **Transactions** and in Overview drill-down modals):
  - **Extra**: Flags/unflags unplanned expenses without leaving the table.
  - **Receivable (off-balance)**: Marks money owed to you with an unknown repayment date so it **does not alter account balances, `Spent`, or `Where it goes`**. When later marked **Paid**, a `refund` inflow is recorded on `ICICI_SalaryAccount`.
  - **Paid**: Records a linked settlement/reversal transaction on `ICICI_SalaryAccount` (for payable `I owe` expenses, creates a `transfer` outflow reducing both `ICICI_SalaryAccount` balance and `I owe`; for `They owe me` transfers or `Pending Receivables`, creates a `refund` inflow increasing balance). Unchecking deletes the linked reversal and restores balances.
  - **Writeoff**: Creates/deletes a linked `isWriteOff` record so small forgiven amounts clear `I owe` / `They owe` balances **without modifying any account balance**.
  - **Edit / Delete**: Deletes also clean up linked reversals, writeoffs, group split flags, recurring payment links, or credit bill links.

---

## 4. Accounts & Cards
- Add, edit, and delete accounts (`Bank account`, `Debit card`, `Credit card`, `Cash`, `Wallet`, or custom types via `Type` Add/Delete combobox).
- Configure `Opening balance` / `Opening available credit`, `Credit limit`, `Bill due day of month` (for credit cards), and `Tile` visibility toggle.
- Click any account row to drill down into all transactions on that account.

---

## 5. Recurring Payments
- Manage monthly scheduled payments with full transaction field mapping (`Name`, `Amount`, `Day`, `Type`, `Person`, `Account`, `Category`, `Payment method`, `Merchant`, `Notes`, `Split group`, `Active`).
- Checking **Paid** records a transaction on `ICICI_SalaryAccount` for the current month and updates `Next upcoming payment`; unchecking deletes the transaction.
- Checking **Writeoff** records a balance-neutral writeoff transaction for the current month; unchecking removes it.

---

## 6. Group Splits
- Create multi-person shared expenses with optional GST (`Total amount before GST`, `GST %`), custom per-person shares, `Paid by` attribution, `Account / card` selection, and optional receipt photo attachments (`Blob`).
- Participant **Paid** checkboxes record split settlements against `ICICI_SalaryAccount` (unchecking reverses them).
- Participant **Writeoff** checkboxes clear the share's owed balance without changing account balances (unchecking reverses them).

---

## 7. Reports
- **Overview split reports**: Aggregates unsettled balances per person and per split group with full drill-down.
- **Monthly cash flow**: Groups calendar months chronologically showing monthly inflows (`Income`), outflows (`Expenses`), `Refunds`, and `Net cash flow`, clickable for monthly drill-down.

---

## 8. Settings: Privacy, Auto-Backup, Cloud Sync & Documentation Download

### Private (`******` Amount Masking)
Checkboxes take effect immediately across Overview tiles, **Transactions**, and drill-down totals, persisting to `privacyMask`:
- **Balance**: Masks all `Balance` values as `******`.
- **Available**: Masks all `Available` values (and inflow amounts in Transactions) as `******`.
- **Spent**: Masks all `Spent` amounts (and `expense` rows in Transactions) as `******`.
- **Pending Receivables**: Masks the `Pending Receivables` tile and off-balance receivable rows as `******`.
- **All**: Masks every monetary amount across tiles, Transactions, and drill-downs as `******` (uncheck to reveal real values).

### Auto-Backup & Restore
- **Non-blocking Auto-Backup**: Debounced (`400ms`) and idle-scheduled (`requestIdleCallback`) background snapshots saved automatically after every mutation to `localStorage` (`finch-finance:auto-backup`), plus an optional linked local JSON file (`Link auto-backup file` via File System Access API).
- **Download backup JSON** & **Restore backup JSON**: Full export and restore of transactions, accounts, recurring schedules, tiles, custom options, and settings.
- **Download features guide (.md)**: Downloads this full functionality Markdown reference (`finch-dashboard-features.md`) directly from Settings.

### Cloud Sync & SQLite Backend (`server/`)
- **Persistent SQLite API (`node:sqlite` + `node:http` + `zod`)**: Normalized relational tables (`transactions`, `split_shares`, `accounts`, `settings`, `sync_log`, `backups`) using integer minor units (`*_paise`) inside atomic SQLite transactions (`npm run dev:server` / `npm run start:server`).
- **GitHub Private Repo Sync & Android PWA**: Deployable via GitHub Pages (`.github/workflows/deploy.yml`) as an installable Android/tablet PWA (`public/manifest.webmanifest`, network-first auto-updating `sw.js`, home-screen icon, `+ Add` quick shortcut, and **Copy device setup link** for one-tap phone/tablet sync setup) with automatic private GitHub repository JSON sync in **Settings**.
- **Multi-User Profiles & Isolated Storage**: Sign-in gate keeping existing data under primary user **Akhil** (`finch-finance`), restricting new user creation exclusively to **Akhil** (in **Settings → User Profile & Security**), and isolating each user's IndexedDB database and sync keys.
- **Offline-First Sync**: IndexedDB stays the primary UI store. Configure `Backend API URL` (defaults to `/api` via Vite proxy), optional `Sync bearer token`, and `Auto-sync after every change` (`pendingChanges` queues offline changes and flushes automatically when back online), or use **Test connection**, **Push to server**, **Pull from server**, and **Create server backup**.
