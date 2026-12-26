<script lang="ts">
  import { page } from "$app/state";
  import BankLogo from "#lib/components/BankLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import { STATEMENT_PROVIDERS } from "#lib/institutions.ts";

  const features = [
    {
      icon: "lucide:mail",
      title: "Imports itself",
      text: "Connect Gmail (read-only) to pull in statements and alerts, or upload a PDF.",
    },
    {
      icon: "lucide:chart-pie",
      title: "See where it goes",
      text: "Transactions get tagged, with cash flow and spending for every month.",
    },
    {
      icon: "lucide:chart-line",
      title: "Know your net worth",
      text: "Balances minus card dues, tracked month by month.",
    },
  ];

  // Only banks with statement import that isn't beta
  const banks = STATEMENT_PROVIDERS.filter(
    (bank) => bank.supports.length > bank.beta.length,
  );
</script>

<svelte:head>
  <title>Prosper Mint</title>
  <meta
    name="description"
    content="All your money, in one place. Track bank accounts, credit cards, spending and net worth."
  />
</svelte:head>

<div class="mx-auto w-full">
  <section
    class="flex flex-col items-center gap-5 px-2 py-10 text-center sm:py-20"
  >
    <h1
      class="max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-6xl"
    >
      All your money, <span class="text-success">in one place</span>
    </h1>
    <p class="max-w-xl text-base text-balance text-muted-foreground sm:text-lg">
      Track bank accounts, credit cards, spending and net worth. Your statements
      and bank alerts fill it in for you.
    </p>
    <Button size="lg" href={page.data.user ? "/home" : "/login"}>
      {page.data.user ? "Open dashboard" : "Get started"}
      <iconify-icon icon="lucide:arrow-right"></iconify-icon>
    </Button>

    <!-- One screenshot per theme -->
    <div
      class="mt-6 w-full max-w-5xl overflow-hidden rounded-xl border shadow-2xl"
    >
      <img
        src="/screenshot.png"
        alt="Prosper Mint dashboard"
        width="2560"
        height="1600"
        class="w-full dark:hidden"
      />
      <img
        src="/screenshot-wide-home.png"
        alt="Prosper Mint dashboard"
        width="2560"
        height="1600"
        class="hidden w-full dark:block"
      />
    </div>
  </section>

  <section class="grid gap-4 py-6 sm:grid-cols-3">
    {#each features as feature}
      <Card.Root>
        <Card.Header>
          <iconify-icon icon={feature.icon} class="mb-2 text-2xl text-success"
          ></iconify-icon>
          <Card.Title>{feature.title}</Card.Title>
          <Card.Description>{feature.text}</Card.Description>
        </Card.Header>
      </Card.Root>
    {/each}
  </section>

  <section class="flex flex-col items-center gap-3 px-2 py-6 text-center">
    <h2 class="text-2xl font-semibold tracking-tight">Your inbox, read-only</h2>
    <p class="max-w-xl text-balance text-muted-foreground">
      Prosper Mint only opens emails from your banks and card issuers, to import
      transaction alerts and statements. It can't send, change or delete your
      email, and you can disconnect at any time.
    </p>
  </section>

  <section class="flex flex-col items-center gap-5 py-10 text-center sm:py-16">
    <h2 class="text-2xl font-semibold tracking-tight">Works with your bank</h2>
    <ul class="flex max-w-3xl flex-wrap justify-center gap-2">
      {#each banks as bank}
        <li
          class="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm"
        >
          <BankLogo institution={bank.id} />
          {bank.label}
        </li>
      {/each}
    </ul>
  </section>
</div>
