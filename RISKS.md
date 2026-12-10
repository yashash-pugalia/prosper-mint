# Known Risks / Follow-ups

## `pdfjs-dist` on Vercel Serverless (`src/lib/server/gmail.ts`)

1. **Worker file tracing (`pdf.worker.mjs`):** `pdfjs-dist/legacy/build/pdf.mjs` loads `pdf.worker.mjs` dynamically at runtime. Vercel's Node.js file tracer may omit it in production (and Edge runtime is unsupported).
   - **Fix later:** Explicitly import `pdfjs-dist/legacy/build/pdf.worker.mjs` (or switch to `unpdf` which packages a serverless-ready build).
2. **10s Vercel Hobby timeout (`src/routes/(app)/accounts/+page.server.ts`):** `discoverAccounts` currently downloads and decrypts up to 15 PDFs sequentially in a single request, which can time out on Vercel Hobby if many statement emails match.
   - **Fix later:** Cap `maxResults` lower (e.g. 5–8) or fetch/decrypt in parallel.
