# Fold.money Parity Roadmap

Reference inventory derived from Fold's 62 MCP tools and live account/card schemas, mapped against Prosper Mint's current implementation.

## 1. Accounts & Credit Cards (`/accounts`)

| Fold Capability                                                                                                                                                        | Prosper Mint Status                                                                    | Gap / Next Step                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Bank accounts (`SAVINGS` / `CURRENT`, balance, `holder_name`, `is_closed`, `last_refreshed_at`, `tracking`)                                                            | `accountTable` (`type: 'savings' \| 'credit'`, `institution`, `accountNo`, `balance`)  | Show `balance` on bank cards; add `isClosed` / `lastSyncedAt` later                                                                        |
| Credit cards (`card_name`, `nickname`, `issuer_name`, `card_last_four`, `credit_limit`, `available_credit_limit`)                                                      | `accountTable` has `creditLimit`, `availableLimit`; `statementParser` extracts `label` | Persist & display `cardName` (e.g. `Millennia`) and `balance` (amount due)                                                                 |
| Billing cycles (`current_cycle`, `previous_cycle`, `total_amount_due`, `minimum_amount_due`, `payment_due_date`, `amount_paid`, `remaining_due`, `paid`, `payments[]`) | Not modeled yet                                                                        | Add a `creditCardCycleTable` (or fields) + link bill-payment debits from bank accounts                                                     |
| Addon (parent/child) card families                                                                                                                                     | Not modeled yet                                                                        | Optional `parentAccountId` on `accountTable`                                                                                               |
| Multi-issuer support (`HDFC`, `ICICI`, `Axis`, `Kotak`, `IDFC`, `YES`, `IndusInd`, `SBI`)                                                                              | HDFC Credit Card PDF parser + HDFC/ICICI/SBI logos                                     | Add parsers for ICICI, Axis, Kotak, IDFC, YES, IndusInd statements + logos in `static/bank-logos/`                                         |
| Statement PDFs per cycle                                                                                                                                               | Parsed in-memory on upload / Gmail scan                                                | Store `(accountId, gmailConnectionId, gmailMessageId, statementDate)` to stream PDFs from Gmail (or store encrypted PDFs in Cloudflare R2) |
| Prepaid wallets (`list_wallets`, e.g. Amazon Pay) & Cash on hand (`get_cash_on_hand`)                                                                                  | Not modeled yet                                                                        | Can be `type: 'wallet' \| 'cash'` on `accountTable`                                                                                        |

## 2. Transactions & Cashflow (`/transactions`)

| Fold Capability                                                                                                | Prosper Mint Status                                                                  | Gap / Next Step                                                       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Multi-source transactions (AA/bank sync, CC statements, manual, email)                                         | `transactionTable` (`source: 'manual' \| 'csv' \| 'email'`, `gmailMessageId` dedupe) | Add incremental Gmail alert sync via `gmailConnectionTable.historyId` |
| Categories & merchant tagging (`list_categories`, `find_merchant_to_tag`, `update_transaction`)                | Basic `tag` and `merchant` text fields                                               | Predefined categories + merchant auto-tagging rules                   |
| Split & merge transactions (`split_transaction`, `merge_split`)                                                | Not modeled                                                                          | Add `parentTransactionId` or split lines                              |
| Transaction groups & refund groups (`create_group`, `create_refund_group`, `add_transactions_to_refund_group`) | Not modeled                                                                          | Useful for net-spend calculation after refunds                        |
| Recurring expenses & upcoming cycles (`list_recurring_expenses`, `list_upcoming_recurring_cycles`)             | Not modeled                                                                          | Detect monthly/yearly subscriptions & due dates                       |
| Spending summary (`get_spending_summary`) & Total balance (`get_total_balance`)                                | Basic `/home` summary                                                                | Category/merchant/time-range breakdown + net-worth inclusion toggles  |

## 3. Investments, Net Worth & Liabilities (`/portfolio`)

| Fold Capability                                                                                                                                    | Prosper Mint Status                           | Gap / Next Step                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| Net worth snapshot & history (`get_net_worth`, `get_net_worth_history`) across 13 asset/liability classes with per-account include/exclude toggles | Not unified yet                               | Aggregate `accountTable` + `investmentTable` into liquid / investments / debt rollup |
| Mutual Funds (`list_mf_holdings`, `list_mf_transactions`, `get_mf_portfolio_summary`, `get_mf_insights`)                                           | `investmentTable` (`type: 'mf'`)              | Track folios/ISINs, XIRR, transactions, and insights                                 |
| Stocks (`list_stock_holdings`, `list_stock_transactions`, `get_stocks_portfolio_summary`)                                                          | `investmentTable` (`type: 'stock'`) + NSE API | Track buy/sell transactions & P&L                                                    |
| Fixed Deposits (`list_fixed_deposits`, `calculate_fixed_deposit_maturity`, `renew_fixed_deposit`)                                                  | `investmentTable` (`type: 'fd'`)              | Add maturity date, interest rate, institution                                        |
| Retirement & Govt schemes (`get_epf`, `get_ppf`, `get_nps`)                                                                                        | Not modeled                                   | Add as investment types or dedicated tables                                          |
| Loans & Credit Accounts (`list_credit_accounts`, `get_credit_account`, `get_credit_score`, `get_credit_report`, `list_credit_enquiries`)           | Not modeled                                   | Manual loan tracking first; credit bureau requires licensed integration              |
| Custom Entries (`create_custom_entry`, `list_custom_entries` — property, gold, money lent/borrowed with ownership %)                               | Not modeled                                   | Manual asset/liability entries                                                       |
| Insurance Policies (`list_insurance_policies`, `get_insurance_policy`)                                                                             | Not modeled                                   | Simple policy tracker (premium, renewal date, cover)                                 |

## 4. Collaboration

| Fold Capability                                           | Prosper Mint Status           | Gap / Next Step                                    |
| --------------------------------------------------------- | ----------------------------- | -------------------------------------------------- |
| Spaces (`list_spaces`, `get_space`, `list_space_invites`) | Single-user (`userId` scoped) | Multi-user shared households/spaces (low priority) |

## Suggested Implementation Order

1. **Finish `/accounts` + CC Statement Parsers:** persist `cardName`, `balance` (due), `dueDate`, `minimumDue`; add parsers for ICICI, Axis, Kotak, IDFC, YES, IndusInd; add missing bank logos.
2. **Incremental Gmail Alert Sync:** use `gmailConnectionTable.historyId` to sync daily UPI/card alert emails into `transactionTable`.
3. **Billing Cycles & Bill-Payment Linking:** model statement cycles and link bank debits that pay off CC bills so spending isn't double-counted.
4. **Spending Summary & Net Worth Rollup:** upgrade `/home` and `/portfolio` with category breakdowns and liquid/investments/debt net worth.
5. **Investments & Custom Entries:** expand FDs, MFs, EPF/PPF/NPS, and manual assets/liabilities.
