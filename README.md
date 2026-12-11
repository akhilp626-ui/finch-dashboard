# Finch — Personal Finance Dashboard

Finch is a privacy-first, browser-local personal finance dashboard. The app uses React, TypeScript, Vite, Recharts and Dexie (IndexedDB). Financial records stay in this browser profile; no account connection or external finance API is used.

## Run locally

```powershell
npm install
npm run dev
```

New installations start with an empty dashboard. Build with `npm run build`; run unit tests with `npm test`.

## Current features

- Overview with monthly income, expenses, balance, credit outstanding, budget remaining, daily trend, category breakdown, merchants, and recent transactions.
- Transaction entry, list search, review toggle, deletion, and basic CSV import with duplicate detection.
- Link an Excel tracker once and sync saved workbook edits every five seconds while the dashboard is open.
- Accounts/cards and merchant/category summaries.
- Local JSON data backup; currency and monthly budget preferences.
- Deterministic assistant answers for today, last 7 days, month, top merchants/categories, and savings prompts.

## Storage and privacy

IndexedDB database `finch-finance` stores transactions, accounts and preferences. Amounts are stored as JavaScript numbers; calculations use integer-like rupee values for the seeded and entered data. Do not enter paise precision if exact decimal accounting is required. No full card details are collected. No data is transmitted by the application.

The daily Excel tracker is the preferred input. In Finch, open Settings and choose **Link Excel workbook**, then select `Expense_Daily_Tracker.xlsx`. Finch stores that file handle locally and checks for saved changes while the page is open. Save edits in Excel to trigger synchronization. The browser must support the File System Access API, such as Chrome or Edge. The app does not read unsaved Excel changes. The linked workbook is treated as the source of truth for its synced rows; manual Finch entries are kept separately. A unique Transaction ID should be kept stable when editing a row.

CSV import remains available from Transactions and expects `date`, `description` or `merchant`, and `amount` headers. Positive amounts are treated as expenses and negative amounts as income. A JSON backup is currently export-only.

## Architecture

- `src/services/db.ts`: Dexie database, versioned indexes, first-run seed data, preferences.
- `src/services/excel-parser.ts` and `src/services/excel-link.ts`: local `.xlsx` parsing and linked workbook synchronization.
- `src/types.ts`: shared transaction, account and preference models.
- `src/App.tsx`: UI, local aggregation, transaction workflows, import/export and deterministic assistant.
- `src/style.css`: responsive desktop/mobile styles.
- `docs/`: architecture, schema and development notes.

See [database schema](docs/database-schema.md), [architecture](docs/architecture.md), [user guide](docs/user-guide.md), [development log](docs/development-log.md), and [known limitations](docs/known-limitations.md).
