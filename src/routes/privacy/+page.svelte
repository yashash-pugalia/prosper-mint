<script lang="ts">
  import { SUPPORT_EMAIL } from "#lib/support.ts";
</script>

<svelte:head>
  <title>Privacy Policy | Prosper Mint</title>
  <meta
    name="description"
    content="How Prosper Mint collects, uses, stores, and protects personal and financial information."
  />
</svelte:head>

<article
  class="max-w-3xl mx-auto py-8 sm:py-12 px-2 flex flex-col gap-5 text-sm leading-6"
>
  <header class="flex flex-col gap-2">
    <h1 class="text-3xl font-bold tracking-tight">Privacy Policy</h1>
    <p class="text-muted-foreground">Last updated: December 28, 2026</p>
    <p>
      Prosper Mint is a personal finance application. This policy explains what
      information the app handles, why it handles it, and the choices available
      to you.
    </p>
  </header>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Information the app handles</h2>
    <ul class="list-disc pl-5 flex flex-col gap-1">
      <li>
        <strong>Account and sign-in information:</strong> your email address and,
        when provided by a login provider, your name and provider account identifier.
        Email sign-in codes are stored as hashes, expire after 10 minutes, and are
        removed after use or when replaced by a new code.
      </li>
      <li>
        <strong>Profile information:</strong> your name and any date of birth or mobile
        number you choose to add. Date of birth and phone number can help unlock password-protected
        bank statement PDFs.
      </li>
      <li>
        <strong>Financial records:</strong> account type, institution, account number,
        balances, limits, statement dates and amounts, and transactions including
        merchant names, notes, tags, and payment status. You can enter these details
        or import them from statements and emails.
      </li>
      <li>
        <strong>Connected Gmail information:</strong> if you connect Gmail, the
        app requests the read-only <code>gmail.readonly</code> permission and your
        email address. The app uses Gmail to search for bank statement and transaction-alert
        messages, read the matching messages and their headers, and download statement
        PDF attachments for importing. The Google permission is read-only; the app
        does not send, edit, or delete Gmail messages. The permission itself can technically
        allow read access beyond the messages used by the app, but Prosper Mint uses
        it for the import and sync features described here.
      </li>
      <li>
        <strong>Statement files:</strong> PDFs you upload or import from Gmail, plus
        the parsed financial details and identifiers needed to associate them with
        your account and transactions.
      </li>
    </ul>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">How information is used</h2>
    <p>
      Prosper Mint uses this information to sign you in, show your accounts and
      transactions, calculate cash flow and net worth, unlock and parse
      statements, and import matching bank emails and attachments. Gmail sync
      can run when you request it and on a scheduled basis for connected
      accounts.
    </p>
    <p>
      Google user data is used only to provide these user-facing features.
      Prosper Mint does not sell Google user data, use it for advertising, or
      use it to train generalized AI or machine-learning models. No person reads
      your Gmail data unless you ask for help with your account and agree to it,
      it is needed for security or to investigate abuse, or the law requires it.
    </p>
    <p>
      Prosper Mint's use and transfer to any other app of information received
      from Google APIs will adhere to the
      <a
        class="underline underline-offset-4"
        href="https://developers.google.com/terms/api-services-user-data-policy"
      >
        Google API Services User Data Policy
      </a>, including the Limited Use requirements.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Storage and service providers</h2>
    <p>
      Account and financial records, Gmail connection details, and parsed
      statement information are stored in the app’s database. Statement PDFs are
      kept in private file storage and are provided to you through short-lived
      links after the app checks your account access. OAuth tokens and saved
      statement PDF passwords are encrypted by the app before they are stored;
      other financial records are stored as application data.
    </p>
    <p>
      To operate Prosper Mint, information may be processed by Google (sign-in
      and Gmail), GitHub (sign-in), Resend (one-time login emails), Vercel (app
      hosting and scheduled syncs), Neon (database), and Cloudflare (statement
      file storage). These providers process information to provide their
      services to the app. We do not sell personal or financial information or
      share it for advertising.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Retention and your choices</h2>
    <p>
      We retain account and financial records while your Prosper Mint account is
      active. Disconnecting Gmail removes the app’s saved connection and tokens
      and asks Google to revoke access; imported statements and transactions
      remain in your Prosper Mint account. You can also revoke Prosper Mint’s
      Google access from your Google Account security settings.
    </p>
    <p>
      You can delete your account at any time with “Delete my account” on your
      Profile page. This permanently removes your profile, financial records,
      statement files and Gmail connections from the app’s active systems, and
      asks Google to revoke the app’s Gmail access. Copies in our providers’
      backups and logs expire on their own schedules. If you cannot sign in,
      email <a
        class="underline underline-offset-4"
        href="mailto:{SUPPORT_EMAIL}"
      >
        {SUPPORT_EMAIL}
      </a> to request deletion.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Security</h2>
    <p>
      The app uses HTTPS and account-based access controls. OAuth tokens and
      saved statement PDF passwords are encrypted with AES-256-GCM before
      storage. Statement PDFs are stored in a private bucket and served using
      short-lived links. No method of storage or transmission is completely
      secure.
    </p>
  </section>

  <section class="flex flex-col gap-2">
    <h2 class="text-lg font-semibold">Changes and contact</h2>
    <p>
      This policy may be updated as Prosper Mint changes. The current version
      will be posted on this page. For privacy questions or requests, contact
      <a class="underline underline-offset-4" href="mailto:{SUPPORT_EMAIL}">
        {SUPPORT_EMAIL}
      </a>.
    </p>
  </section>
</article>
