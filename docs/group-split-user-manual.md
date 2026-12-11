# Finch Group Splits — User Manual

## What this section does

Use **Group splits** to record a bill you paid for several people, calculate and adjust each person's share, and track what is still owed. The dashboard stores split data in this browser.

## Create a group split

1. Open **Group splits** from the left navigation.
2. Under **Start a group split**, enter the date, a bill name or comment, and the subtotal before GST.
3. GST defaults to **5%**. Set the default rate for all current participant rows; each row also has its own editable GST rate. Finch calculates each line's tax and the GST-inclusive group total.
4. Choose a category and payment method. Choose **＋ Create new value…** in either dropdown to add a value for later use.
5. Add the people who shared the bill. The first row is **Me** by default and starts with **Paid** checked because you paid the original bill. Change that name if you prefer a different name.
6. Select a saved person or choose **＋ Create new value…** to add a new name.
7. Finch starts with equal base shares. Every participant line is editable, including its pre-GST share, GST rate, GST amount, and GST-inclusive total. Editing the subtotal or an earlier share adjusts the final share; editing the final share updates the subtotal. Tax and gross totals recalculate as values change.
8. If you attach a bill photo, it is kept with the split as a reference. Enter the subtotal and GST rate yourself; the app does not read the amount or tax from the photo.
9. Check the allocated subtotal and GST-inclusive total before saving. Base shares must reconcile to the subtotal to the cent.
10. Set **Paid by** for each share. Leave it as **Me** when you paid the bill; select or add the person who covered your share when somebody else paid for you.
11. Select **Save group split**. The saved card shows the subtotal, GST, total, each person’s GST-inclusive share, who paid, paid status, and remaining amount due.

### Example

For a 500 subtotal shared by five people at 5% GST, the bill total is 525. Finch allocates 105 to each person. Your own row starts as paid; the other four show as due until they are marked paid or you record their refunds.

## Use the Paid checkbox

- When creating a split, check **Paid** for anyone whose share has already been settled. Leave it unchecked when they still owe their share.
- On a saved split card, use the **Paid** checkbox beside a person to mark their full remaining share settled or reopen it as due.
- A paid share shows **Settled** and contributes zero to the group's **Still owed** amount.
- A share named **Me** is automatically marked paid and cannot be unchecked; your own share is treated as settled.
- When somebody else paid your share, check **Paid** after you pay them back. The share and group outstanding amount become settled.

## Record a repayment to someone who paid for you

1. Select **＋ Add transaction rows** and add an **Expense** for the amount you paid back.
2. In **Person**, select the person you repaid (transactions default to **Me**; change it for this repayment).
3. Select the matching group in **Split group (repayment)**. This links the expense to the amount you owed that person.
4. Save the row. The expense reduces the mapped payer's outstanding share. You can also mark the share **Paid** to settle it in full.

## Record a refund from someone

Use a **Refund** transaction when a person pays you back:

1. In **Group splits**, select **＋ Add transaction rows**.
2. In a row, choose **Refund** as the type and enter the amount received.
3. In **Refund from**, select the person or create their name.
4. Choose the matching **Split group**. This dropdown appears when there are saved group splits.
5. Add a comment if useful, then save the transaction rows.
6. Return to the group card. The refund appears against that person's share and reduces the due amount. For example, a 40 refund against a 100 share leaves 60 due.

Refunds are matched by both person and split group. If a person's refund is larger than their share, the displayed due amount stops at zero.

## Add multiple transactions at once

The **＋ Add transaction rows** button opens a spreadsheet-style entry grid. Fill one row per transaction, select **＋ Add row** for more, then save the batch together. The columns include Date, Type, Person, Amount, Category, Payment method, Merchant, Account / card, Comments, and split/refund mapping. Person defaults to **Me**; select or add a different person for a transaction paid on their behalf. Merchant, account, category, payment method, and person dropdowns let you create values for future use.

Types are **Expenses**, **Income**, **Transfer**, and **Refund**. Categories, payment methods, and person names can be created from their dropdowns. Each refund must identify a person; when group splits exist, choose the split group too.

## Mark a mapped-person transaction paid

In the **Transactions** list, use the **Paid** checkbox on any transaction mapped to a person other than **Me**. Checking it creates a same-amount reverse transaction dated today and marks the original paid. Unchecking it deletes that linked reverse transaction and restores the unpaid balance. The generated entry is labeled **Paid reversal**; deleting the original also deletes its linked reversal.

## Delete a saved combobox value

1. Open a dropdown that supports saved custom values, such as **Category**, **Payment method**, **Merchant**, **Account / card**, or **Person**.
2. Select **Manage saved values…** near the bottom of the list.
3. Select **Delete** beside the custom value you want to remove.
4. Confirm the removal, then select **Done**.

This removes the custom value from future dropdown choices. Built-in choices and configured account records cannot be deleted here. Existing transactions and splits keep their saved values; deleting an option does not delete or rewrite financial records. For **Person**, values still used by saved records remain visible in those records, but are no longer offered as reusable custom choices.

Every transaction has a **Person** mapping that defaults to **Me**. Change it when the transaction belongs to someone else. For a repayment to a person who covered your share, choose the payer as Person and link the expense to the relevant split group.

## Budgets, goals, and recurring payments

- **Budgets:** Set an overall monthly limit and optional category limits. The dashboard shows current spending against each limit. Overview calls out when you reach 80% of your overall limit.
- **Savings goals:** Create a named target, then record contributions to show progress. Goal progress is stored on this device.
- **Recurring payments:** Save the name, amount, and day of month for an expected payment. Check **Paid** to mark this month's occurrence settled; uncheck it to reopen the reminder. Paid occurrences are skipped by the Overview upcoming-payment tile. The schedule is a reminder only and does not create a transaction or change account balances.
- **Spending alerts:** Overview can flag expenses that are at least three times the recent median for that category (with at least four prior transactions), and expenses over your configurable large-expense threshold. The initial threshold is 10,000 in the selected currency.

## Accounts and card balances

1. Open **Accounts & cards** from the navigation.
2. Enter a unique account/card name, institution, and type. For a credit card, enter its credit limit and opening available credit; for a debit card or bank account, enter the opening balance.
3. Save it, then choose that account/card in the **Account / card** column for each transaction.
4. Debit/bank balances subtract expenses and transfers and add income and refunds. Credit available balance subtracts purchases and adds payments/transfers and refunds. The Overview’s **Credit outstanding** tile shows credit limit minus available credit.

Balances recalculate from all transactions assigned to that exact account name. Enter opening balances as of before the transactions recorded in Finch to avoid counting activity twice.

Each configured account/card also has its own tile on Overview. The tile shows its current balance or available credit and the number of assigned transactions. Select the tile to open that account’s transactions.

## Reports and drill-downs

The Overview contains person-wise balances in both directions (**You owe** and **They owe you**) and split-wise bill totals. An expense transaction mapped to a person other than **Me** is counted as an amount you owe that person; a transfer mapped to the same person reduces that balance. Split-linked transactions continue to settle the corresponding group share. Select a report row or summary tile to see the transactions behind it.

## Bill photos and privacy

Bill photos are attached locally to the split record and are not sent to an OCR or cloud service. Finch uses the subtotal and GST rate you enter; it cannot extract totals or tax from the photo.

## Large split lists

The section initially displays 25 group splits. Select **Show 25 more** to reveal additional entries.
