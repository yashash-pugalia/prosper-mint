# <img src="static/logo.png" alt="" width="28"> Prosper Mint

Personal finance tracker for Indian bank accounts and credit cards. It imports statements and transaction alerts, then shows your net worth, cash flow and spending in one place.

**[prosper.yashash.com](https://prosper.yashash.com)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="static/screenshot-wide-home.png">
  <img src="static/screenshot.png" alt="Prosper Mint home screen with accounts, net worth history, cash flow and recent transactions">
</picture>

## Features

- Savings accounts and credit cards with balances, limits and card bills
- Import statement PDFs by upload or from Gmail (read-only), including password-protected ones
- Transactions from bank alert emails, plus manual entries, with category tags
- Net worth history, monthly cash flow and spending by category
- Daily scheduled Gmail sync
- Installable as an app (PWA), with light and dark mode
- Sign in with an emailed code, GitHub or Google

## Supported banks

| Bank             | Statements                  | Alert emails         |
| ---------------- | --------------------------- | -------------------- |
| American Express | –                           | Credit card          |
| Axis             | Credit card                 | –                    |
| DCB              | Savings                     | –                    |
| Federal          | Credit card (beta)          | –                    |
| HDFC             | Credit card, savings (beta) | Credit card, savings |
| ICICI            | Credit card                 | Credit card          |
| IDFC FIRST       | Credit card                 | Credit card          |
| IndusInd         | Credit card                 | –                    |
| Kotak            | Credit card                 | –                    |
| SBI              | Savings, credit card (beta) | Savings              |
| Yes              | Credit card (beta)          | Credit card          |

Banks and sender addresses are listed in [`src/lib/institutions.ts`](src/lib/institutions.ts).

## Stack

SvelteKit and Svelte 5, Tailwind CSS with shadcn-svelte, Drizzle on Postgres (Neon), Lucia auth, Cloudflare R2 for statement PDFs, Resend for login emails, hosted on Vercel.

## Development

Needs Node 22.17 or newer and a Postgres database that [`@vercel/postgres`](https://www.npmjs.com/package/@vercel/postgres) can connect to, such as Neon.

```sh
npm ci
cp .env.example .env   # fill it in, see below
npm run db:migrate
npm run dev            # http://localhost:5173
```

### Environment

| Variables                                                                           | Used for                                                          |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `POSTGRES_URL`                                                                      | Database                                                          |
| `DATA_ENCRYPTION_KEY`                                                               | Encrypts Gmail tokens and PDF passwords (`openssl rand -hex 32`)  |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Google sign-in and Gmail import                                   |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                                          | GitHub sign-in                                                    |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`       | Storing statement PDFs                                            |
| `RESEND_API_KEY`, `RESEND_FROM`                                                     | Login emails. Without a key, dev shows the code on the login page |
| `CRON_SECRET`                                                                       | Protects the daily sync endpoint                                  |

For Gmail import, enable the Gmail API in your Google Cloud project and add `http://localhost:5173/api/gmail/callback` as a redirect URI, alongside the sign-in one from `.env.example`.

Before deploying Google signup prefills, enable the People API and add the `https://www.googleapis.com/auth/user.birthday.read` and `https://www.googleapis.com/auth/user.phonenumbers.read` scopes to the production OAuth consent screen.

### Scripts

| Command               | Does                                   |
| --------------------- | -------------------------------------- |
| `npm run check`       | Type check                             |
| `npm run lint`        | Check formatting                       |
| `npm run format`      | Fix formatting                         |
| `npm test`            | Parser tests                           |
| `npm run build`       | Production build                       |
| `npm run db:generate` | Create a migration from schema changes |
| `npm run db:studio`   | Browse the database                    |

## Releasing

Version lives in `package.json` (SemVer, 0.x until 1.0). To release:

```sh
npm version minor   # or patch / major; commits and tags vX.Y.Z
git push --follow-tags
gh release create vX.Y.Z --generate-notes
```

Note in the release if it includes a Drizzle migration (applied automatically on production deploys).
