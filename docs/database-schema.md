# Database schema

Database name: `finch-finance`; provider: IndexedDB via Dexie. Schema version 1:

| Store | Primary key | Indexed fields | Current model |
|---|---|---|---|
| `transactions` | `id` | `date`, `type`, `category`, `merchant`, `account`, `importSource`, `[date+type]` | `Tx`: original description, normalized merchant, amount, type, category, account, payment, optional notes, tags, reference number, classification, import source, review flag |
| `accounts` | `id` | `type` | `Account`: nickname, institution, account type, balance, optional credit limit |
| `settings` | `key` | `key` | preference value; defaults are INR, Monday-start week and ₹45,000 monthly budget |

The brief's normalized merchant aliases, budgets, recurring items, goals, statements, settlements, splits, import history and recommendation models are not yet present. Amounts currently use JavaScript numbers; exact decimal-safe storage (for example integer minor units) is a required follow-up before relying on paise-level balances. No full card number, CVV, PIN or bank password is stored.
