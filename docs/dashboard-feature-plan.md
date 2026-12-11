# Dashboard feature plan and delivery

The dashboard work is ordered to stabilize the app first, keep balances accurate, make reports traceable, then add lightweight planning tools.

| Phase | Scope | Status |
|---|---|---|
| 1. Stabilize the app | Restore the React application entry point, use one source for dev and production, and keep app integration tests passing. | Complete |
| 2. Settlement accuracy | Store the person mapped to each transaction, store who paid each split share, apply refunds and repayments to the linked share, and let Paid settle it. | Complete |
| 3. Transaction-entry improvements | Templates, duplicate detection, and entry workflow redesign. | Excluded at the user's request; existing batch entry remains available. |
| 4. Excel sync improvements | Sync previews, duplicate and invalid-row reports, reconnect controls, and sync audit. | Excluded at the user's request; Excel upload is not required. |
| 5. Traceable reports | Person-wise and split-wise reports, monthly cash flow, and clickable summary totals. | Complete |
| 6. Planning features | Overall and category budgets, threshold alerts, savings goals, and recurring payment reminders. | Complete |

## Delivery notes

- Group repayment balances are calculated by one shared settlement service and indexed by split group for larger histories.
- Recurring items are reminders only. The app does not create, send, or schedule financial transactions.
- Savings contributions are entered manually; they do not alter transaction records.
- Unusual spending is flagged when a current-month expense is over three times the category median from the preceding three months, with at least four prior transactions. Large-spend alerts use a configurable threshold.
- All data remains in the browser's local IndexedDB and settings store.

## Verification

- `npm test -- --reporter=dot`
- `npm run build`
- The transaction workflow test case matrix records the covered scenarios and any limitations.
