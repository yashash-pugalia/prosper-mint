<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { page } from "$app/state";
  import BankLogo from "#lib/components/BankLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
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

  // Labels show from lg up, so the tooltip is only for the icon-only view.
  const labelsVisible = new MediaQuery("min-width: 1024px");
</script>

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

  <footer
    class="flex flex-wrap items-center justify-between gap-3 border-t py-6"
  >
    <div class="flex items-center">
      <Button variant="link" size="sm" href="/privacy">Privacy</Button>
      <Button variant="link" size="sm" href="/terms">Terms</Button>
      <span class="px-2 text-xs">v{__APP_VERSION__}</span>
    </div>

    <div class="flex items-center">
      {#each [{ icon: "lucide:github", label: "GitHub", href: "https://github.com/yashash-pugalia" }, { icon: "lucide:linkedin", label: "LinkedIn", href: "https://www.linkedin.com/in/yashash-pugalia" }, { icon: "lucide:twitter", label: "X (Twitter)", href: "https://x.com/yashash_pugalia" }, { icon: "ic:outline-discord", label: "Discord", href: "https://discord.com/users/759823534100316200" }, { icon: "lucide:youtube", label: "YouTube", href: "https://www.youtube.com/@yashashpugalia" }, { icon: "lucide:mail", label: "Email", href: "mailto:yashash1511@gmail.com" }] as e}
        <Tooltip.Root disabled={labelsVisible.current}>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="link"
                size="sm"
                href={e.href}
                aria-label={e.label}
              >
                <iconify-icon icon={e.icon}></iconify-icon>
                <span class="hidden lg:inline">{e.label}</span>
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>{e.label}</Tooltip.Content>
        </Tooltip.Root>
      {/each}
    </div>
  </footer>
</div>
