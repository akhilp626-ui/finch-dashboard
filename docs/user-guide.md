# User guide

On first launch, Finch creates sample records so the Overview has something to show. Use **Add transaction** to record income, expenses, transfers or refunds. Description and positive amount are required; category, date, merchant and account can be adjusted. Transactions can be searched, marked reviewed, and deleted from the Transactions page.

For daily entry, open the supplied Excel tracker and add one transaction per row on the **Transactions** tab. Fill **Date**, **Description**, **Amount (INR)**, **Type**, and a unique **Transaction ID**. Keep each ID unchanged when editing its row. Other columns are optional. Save the workbook after making changes.

In Finch, open **Settings** and choose **Link Excel workbook**. Select the tracker file and grant read access. Finch checks the saved workbook every five seconds while the page is open. Changes to the workbook update its synced transaction rows in Finch. Rows entered directly in Finch remain separate. If browser access expires, choose **Reconnect workbook**. **Unlink** stops watching and keeps transactions already synced to this device.

Use **Import CSV** from Transactions when you need a one-time import. Download a JSON backup from Settings. This release does not restore JSON backups yet.

Use **Ask Finch** for questions about today's spend, the last seven days, this month's totals, top merchants/categories and broad savings prompts. Responses are based on currently stored local records.
