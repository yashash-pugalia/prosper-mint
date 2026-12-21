<script lang="ts">
  import { SUPPORT_EMAIL } from "#lib/support.ts";
</script>

<svelte:head>
  <title>Terms of Service | Prosper Mint</title>
  <meta
    name="description"
    content="Terms for using Prosper Mint, a personal finance tracking application."
  />
</svelte:head>

<article
  class="max-w-3xl mx-auto py-8 sm:py-12 px-2 flex flex-col gap-5 text-sm leading-6"
>
  <header class="flex flex-col gap-2">
    <h1 class="text-3xl font-bold tracking-tight">Terms of Service</h1>
    <p class="text-muted-foreground">Last updated: December 13, 2026</p>
    <p>
      These terms apply when you use Prosper Mint, a personal finance tracking
      application operated by Yashash Pugalia. By using the app, you agree to
      these terms. If you do not agree, do not use the app.
    </p>
  </header>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">What the app does</h2>
    <p>
      Prosper Mint helps you organize accounts, statements, transactions, cash
      flow, and net worth. It can read matching Gmail messages and statement
      attachments when you choose to connect Gmail. The app does not initiate
      payments or make changes to your bank or Gmail accounts.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Your account and information</h2>
    <p>
      You are responsible for keeping access to your sign-in methods secure and
      for the accuracy of information you enter. Only connect accounts you are
      authorized to use. You can disconnect Gmail from Prosper Mint or revoke
      its access from your Google Account settings. See our
      <a class="underline underline-offset-4" href="/privacy">Privacy Policy</a>
      for how information is handled and how to request deletion.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Not financial advice</h2>
    <p>
      Prosper Mint provides summaries and calculations for informational
      purposes. It is not a bank, financial adviser, tax adviser, or broker, and
      it does not provide financial, investment, tax, or legal advice. Imported
      or calculated information may be incomplete or inaccurate. Check important
      figures against your bank or card provider before relying on them.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Acceptable use and availability</h2>
    <p>
      Do not misuse the app, interfere with its operation, or attempt to access
      another person’s information. The app is provided as available; features
      may change or be unavailable, and we may suspend access when needed to
      protect the service or its users.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Changes and contact</h2>
    <p>
      These terms may be updated as Prosper Mint changes. The current version
      will be posted on this page. For questions, contact
      <a class="underline underline-offset-4" href="mailto:{SUPPORT_EMAIL}">
        {SUPPORT_EMAIL}
      </a>.
    </p>
  </section>
</article>
