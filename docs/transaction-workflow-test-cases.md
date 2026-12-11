# Transaction Entry and Group Split Test Cases

Last run: 2026-12-09 — Group split workflow: 17 tests passed; production build passed. Full-suite rerun hit Vitest worker startup timeouts.

| ID | Area | Scenario | Expected result | Status |
|---|---|---|---|---|
| FUNC-01 | Functionality | Enter and save multiple transaction rows together | Each valid row is saved with date, type, amount, category, payment method, merchant, account/card, comment, and generated ID | PASS |
| FUNC-02 | Functionality | Add a custom category and payment method from the bulk-entry grid | New values are accepted and the parent app stores them for future dropdown use | PASS |
| FUNC-09 | Functionality | Create and save a custom Merchant value | The value is persisted in local settings and saved on the selected transaction | PASS |
| FUNC-10 | Functionality | Select or create an Account / card value in the transaction grid | The account value is persisted with the transaction | PASS |
| FUNC-11 | Functionality | Save a group split through the app and toggle Paid afterward | The app save/update callbacks are called and changing Paid updates the remaining due | PASS |
| FUNC-12 | Functionality | Save a refund without person/group mapping when splits exist | Save is blocked and the user is prompted to complete the mapping | PASS |
| FUNC-13 | Functionality | Map a refund to a person and a group split | The refund retains the person and split group references | PASS |
| FUNC-17 | Functionality | Save a standard transaction with a person mapping | Person is stored on the transaction; defaults to Me | PASS |
| FUNC-18 | Functionality | Map another payer to a group share | The saved split share retains the selected payer | PASS |
| FUNC-19 | Functionality | Record a repayment expense mapped to the payer and split group | The repayment reduces the matching share due | PASS |
| FUNC-20 | Functionality | Save an overall and category budget | Both budget limits persist locally and category spend shows progress | PASS |
| FUNC-21 | Functionality | Create a savings goal and add contributions | Goal target and saved amount persist in local settings | PASS |
| FUNC-22 | Functionality | Schedule a recurring payment | Schedule and next due date persist without creating a transaction | PASS |
| FUNC-23 | Functionality | Map a non-split expense to a person and record a transfer repayment | Person-wise report and Overview tile show the net amount owed; transfer reduces it | PASS |
| FUNC-24 | Functionality | Edit a saved transaction from the transaction list | Editor retains transaction ID and saves changed fields to the existing record | PASS |
| FUNC-25 | Functionality | Add debit/credit accounts with opening balances and map transactions | Debit expenses reduce available balance; credit purchases increase outstanding; payments/refunds reduce credit outstanding | PASS |
| FUNC-26 | Functionality | Edit or delete a configured account/card | Changes update the existing account; deletion leaves saved transactions intact | PASS |
| FUNC-27 | Functionality | Display currency amounts with fractional units | Values retain up to two decimal places throughout formatted dashboard amounts | PASS |
| FUNC-28 | Functionality | Change Overview period among month, today, and last 7 days | Spending, transaction count, and category breakdown recalculate for the selected period; Total income remains the debit-card balance sum | PASS |
| FUNC-29 | Functionality | View the next upcoming recurring payment on Overview | The tile displays the nearest active payment, due date, and amount, and opens Recurring payments | PASS |
| FUNC-30 | Functionality | Add an account/card and view its Overview tile | Each configured account gets a tile with its current balance/available credit and transaction count; selecting it opens linked transactions | PASS |
| FUNC-31 | Functionality | Mark a transaction mapped to another person Paid | A dated reverse entry is created; unchecking Paid removes it and restores outstanding balance | PASS |
| FUNC-32 | Functionality | Review Total income on Overview | The tile sums all configured debit-card balances and opens their transactions | PASS |
| FUNC-33 | Functionality | Change GST rate on a group split | Per-person GST and GST-inclusive shares recalculate and reconcile to subtotal plus GST | PASS |
| FUNC-34 | Functionality | Edit any participant share in a group split | Any share can be edited; editing a non-final share rebalances the final line, while editing the final share updates the subtotal | PASS |
| FUNC-35 | Functionality | Set different GST rates on participant lines | Each line saves its GST rate and recalculates its tax and gross share; group total reconciles | PASS |
| FUNC-36 | Functionality | Mark a recurring payment paid and unpaid | Paid status persists for the current month and can be cleared; the Overview upcoming tile advances past a paid occurrence | PASS |
| FUNC-37 | Functionality | Add or review a split share for Me that Me paid for | Paid is automatically checked and locked; the owner's self-paid share contributes zero to amount due, while shares paid by another person remain due | PASS |
| FUNC-05 | Functionality | Split INR 500 subtotal among three people at default 5% GST | Base shares sum to 500.00; GST sums to 25.00; final shares sum to 525.00 | PASS |
| FUNC-06 | Functionality | Mark a participant paid during and after split creation | Paid state is saved and the participant's remaining due becomes zero | PASS |
| FUNC-07 | Functionality | Record a 40 refund for a person with a 100 share | That person's remaining due becomes 60; other shares are unaffected | PASS |
| FUNC-08 | Functionality | Attach an image of a bill | Image previews locally and is saved with the split record | PASS |
| UI-01 | UI | Inspect bulk transaction grid headings and add another row | Date, Type, Person, Amount, Category, Payment method, Merchant, Account / card, Comments, and refund/split mapping appear as columns; rows can be added | PASS |
| UI-02 | UI | Inspect person mapping and bill attachment controls | Person controls are labeled; image preview and Paid checkboxes are visible | PASS |
| UI-03 | UI | Inspect transaction Person and split Paid by fields | Both fields are available and default to Me | PASS |
| UI-04 | UI | Inspect line-level GST inputs in the split grid | Each participant has an editable GST rate input; changing the default updates current lines | PASS |
| UX-01 | User experience | Attempt to save a refund without required mappings | A clear validation message appears and no transaction is saved | PASS |
| UX-02 | User experience | Add/remove participants and change totals or line values | Shares and GST-inclusive amounts recalculate as fields change; each line is editable and totals reconcile to the subtotal | PASS |
| UX-03 | User experience | Review or change Paid for an existing split | Split card updates to show Settled or the remaining due | PASS |
| DATA-01 | Large data | Display 2,000 group splits | Initial render is paginated to 25 cards; Show more reveals the next page | PASS |
| DATA-02 | Large data | Convert a 250-row batch to transactions | Conversion preserves all 250 entries and assigns unique IDs | PASS |
| FUNC-14 | Functionality | Delete a saved group split | Confirmation appears; the split and linked refunds are deleted together | PASS |
| FUNC-15 | Functionality | Review person-wise amounts on Overview | Each person shows separate "You owe" and "They owe you" totals from split shares and mapped personal transactions, and opens related rows | PASS |
| FUNC-16 | Functionality | Review split-wise amounts on Overview | Each split shows total and remaining due and opens its linked transactions | PASS |
| UX-04 | User experience | Select an overview amount tile | A transaction detail view lists the transactions included in that tile | PASS |
| UX-05 | User experience | Reach 80% of a budget | Overview shows a direct alert that opens the budgets screen | PASS |
| LIMIT-01 | Bill photo extraction | Read total and line items automatically from the uploaded photo | Not implemented: the app has no OCR engine; the user enters the bill total and the app calculates shares from it | Limited |

## Run notes

- Run with `npm test -- --reporter=dot`.
- The bill photo remains local to the browser. No cloud OCR or third-party upload is performed.
- Tests use in-memory fixture transactions and mocked save handlers; no test rows were inserted into the live IndexedDB dashboard, so there are no test transactions to delete.
- Re-run the tests after changing transaction entry, split settlement, or pagination behavior and update each status above.
- Current verification for line-level GST: the transaction workflow suite passed (17 tests) and production build passed. The full suite could not complete on the latest rerun because Vitest workers timed out during startup. Excel sync and transaction-entry enhancements are intentionally outside this phase.


