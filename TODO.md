# Project Notes, Risks & Roadmap

## Known Risks / Follow-ups

### Auto-tagging & categorization

Current rule/keyword-based auto-tagging (`inferTransactionMeta` in `src/lib/categories.ts`) performs poorly on real-world UPI/statement narrations and misses most merchants. Keep automatic tagging on ingestion, and move to an LLM-based categorization approach in the future.

### Vercel deployment

PDF discovery now processes up to 15 matching messages in batches of three and adds one reviewed account per confirmation. The Gmail batch can still approach the Hobby function timeout, and this workspace has not verified `qpdf.wasm` file tracing in a deployed Vercel function. Confirm both against the deployed runtime before removing this risk item.

### Icons

Icons use the `<iconify-icon>` web component, which fetches each icon from the Iconify API at runtime (late render, needs API access, no SSR output). Iconify docs prefer bundled SVG + CSS: switch to the Tailwind v4 plugin (`@iconify/tailwind4` with `@iconify-json/lucide`, `mdi`, `fa6-brands`, used as `icon-[lucide--house]`). Icons whose names are built at runtime (`item.icon`, `tile.icon`, `opt.icon`, `e.icon`) need their full class strings written out so Tailwind can scan them. Then drop `iconify-icon` and the `1em` sizing rule in `app.css`.

---

## Remaining Fold Parity Work

This section tracks gaps that are not covered by the current app. Existing support for accounts, statement discovery and storage, Gmail transaction-alert (txAlert) sync, card cycles, transaction categories/splits, cash-flow summaries, net-worth snapshots, and manual investment/custom entries is omitted.

### Accounts and credit cards

- Distinguish current accounts from savings accounts in storage, parsing, and account views.
- Match bank payment transactions to credit-card cycles automatically, then reconcile payments and remaining dues. Transactions can now be linked to a card manually; cycle payment tracking still requires a separate manual update.
- Validate statement parsing against real PDFs for Axis, Kotak, IDFC FIRST, YES, and IndusInd, and add their image logos. The generic parser and initials fallback exist, but are not equivalent to tested issuer-specific support and branded logos.

### Investments and liabilities

- Mutual funds: evaluate automated portfolio/CAS import (`MFCentral` APIs require partner/RIA/distributor commercial onboarding with OAuth + encrypted OTP/CAS flows and offer no self-serve personal API keys; practical paths for this app are automated CAMS/KFintech e-CAS PDF parsing via Gmail/R2/PDF pipeline, or an Account Aggregator / commercial middleware). Also store folio and ISIN details, purchase/redemption ledger, XIRR, and portfolio insights (current holdings are manual name, units, and value rows).
- Stocks: store buy/sell transactions and calculate realized/unrealized P&L. Current holdings are manual quantity rows valued from NSE prices.
- Fixed deposits: calculate maturity using actual compounding and payout terms. The current estimate uses simple interest.
- Custom entries: support ownership percentage. EPF/PPF/NPS and loans can currently be represented as generic manual entries; there is no provider sync.
- Insurance: add policy fields for premium, cover amount, and renewal/payment schedule. Today insurance is only a custom-entry category.
- Credit bureau data: credit accounts, score, reports, and enquiries need a licensed provider integration.

### Collaboration

- Shared household spaces and invitations. The app is currently scoped to one user.
