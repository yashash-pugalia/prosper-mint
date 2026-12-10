# Project Notes, Risks & Roadmap

## Known Risks / Follow-ups

### Vercel deployment

PDF discovery now processes up to 15 matching messages in batches of three and adds one reviewed account per confirmation. The Gmail batch can still approach the Hobby function timeout, and this workspace has not verified `qpdf.wasm` file tracing in a deployed Vercel function. Confirm both against the deployed runtime before removing this risk item.

---

## Remaining Fold Parity Work

This section tracks gaps that are not covered by the current app. Existing support for accounts, statement discovery and storage, Gmail alert sync, card cycles, transaction categories/splits/groups/recurring detection, cash-flow summaries, net-worth snapshots, and manual investment/custom entries is omitted.

### Accounts and credit cards

- Distinguish current accounts from savings accounts in storage, parsing, and account views.
- Match bank payment transactions to credit-card cycles automatically, then reconcile payments and remaining dues. Transactions can now be linked to a card manually; cycle payment tracking still requires a separate manual update.
- Validate statement parsing against real PDFs for Axis, Kotak, IDFC FIRST, YES, and IndusInd, and add their image logos. The generic parser and initials fallback exist, but are not equivalent to tested issuer-specific support and branded logos.

### Investments and liabilities

- Mutual funds: store folio and ISIN details, a purchase/redemption ledger, XIRR, and portfolio insights. Current holdings are manual name, units, and value rows.
- Stocks: store buy/sell transactions and calculate realized/unrealized P&L. Current holdings are manual quantity rows valued from NSE prices.
- Fixed deposits: calculate maturity using actual compounding and payout terms. The current estimate uses simple interest.
- Custom entries: support ownership percentage. EPF/PPF/NPS and loans can currently be represented as generic manual entries; there is no provider sync.
- Insurance: add policy fields for premium, cover amount, and renewal/payment schedule. Today insurance is only a custom-entry category.
- Credit bureau data: credit accounts, score, reports, and enquiries need a licensed provider integration.

### Collaboration

- Shared household spaces and invitations. The app is currently scoped to one user.

---

## Future TODOs

### Replace DaisyUI with `shadcn-svelte`

Now that Svelte 5 and Tailwind CSS v4 are in place, replace `daisyui` and `theme-change` with `shadcn-svelte` + `mode-watcher`:

1. Remove `daisyui` and `theme-change` from `package.json` and the `@plugin "daisyui"` block from `src/routes/app.pcss`.
2. Run `npx shadcn-svelte@latest init` to set up `components.json`, `#lib/utils` (`cn`), and CSS theme variables (`:root` / `.dark`), and install `mode-watcher` (`<ModeWatcher />`, `setMode`, `$mode` for `svelte-sonner`'s `<Toaster />` and footer theme toggle).
3. Add required primitives: `button`, `dialog`, `input`, `textarea`, `label`, `select`, `checkbox`, `switch`, `badge`, `table`, `card`, `separator`, `alert`, `tooltip`.
4. Migrate all 11 `<dialog class="modal">` modals (`accounts`, `portfolio`, `transactions`, `ImportModal`) to controlled `<Dialog.Root bind:open>` components, replace `form-control` / `fieldset` / `btn` / `badge` / `table` / `toggle` / `checkbox` / `loading-spinner` classes, and map `bg-base-*`, `bg-neutral`, `text-success`, `text-error` tokens to shadcn semantic variables (`bg-card`, `bg-muted`, `bg-primary`, etc.).
5. Verify `Select` / `Checkbox` / `Switch` serialization inside SvelteKit `use:enhance` forms and `sveltekit-search-params` filter bindings.
