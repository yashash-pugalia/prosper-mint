<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { page } from "$app/state";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";

  // Labels show from lg up, so the tooltip is only for the icon-only view.
  const labelsVisible = new MediaQuery("min-width: 1024px");
</script>

<div class="mx-auto w-full">
  <section
    class="flex flex-col gap-4 items-center text-center py-10 sm:py-16 border-b px-2"
  >
    <h1
      class="text-5xl sm:text-7xl lg:text-8xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-success to-info"
    >
      Prosper Mint
    </h1>

    <h2 class="text-2xl sm:text-4xl lg:text-5xl font-semibold tracking-tight">
      Get in charge of your money.
    </h2>

    <p class="text-base sm:text-lg max-w-xl text-muted-foreground">
      Get a clear picture of your finances—bank accounts, credit cards, cash
      flow, and net worth—so you can make better decisions effortlessly.
    </p>

    <div class="flex flex-wrap items-center justify-center gap-3 mt-2">
      <Button size="lg" href={page.data.user ? "/home" : "/login"}>
        {page.data.user ? "Open Dashboard" : "Get Started"}
      </Button>
    </div>

    <div
      class="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl w-full mt-8 text-left"
    >
      <div
        class="bg-card border rounded-xl p-4 shadow-sm flex items-start gap-3"
      >
        <iconify-icon
          icon="lucide:landmark"
          class="text-2xl shrink-0 mt-0.5 text-success"
        ></iconify-icon>
        <div>
          <div class="font-semibold text-sm">Banks & Cards</div>
          <p class="text-xs text-muted-foreground mt-0.5">
            Sync Gmail statements & alerts automatically with R2 statement
            storage.
          </p>
        </div>
      </div>
      <div
        class="bg-card border rounded-xl p-4 shadow-sm flex items-start gap-3"
      >
        <iconify-icon
          icon="lucide:receipt-text"
          class="text-2xl shrink-0 mt-0.5 text-info"
        ></iconify-icon>
        <div>
          <div class="font-semibold text-sm">Smart Cash Flow</div>
          <p class="text-xs text-muted-foreground mt-0.5">
            Auto-tag merchants, split bills, and exclude internal transfers.
          </p>
        </div>
      </div>
      <div
        class="bg-card border rounded-xl p-4 shadow-sm flex items-start gap-3"
      >
        <iconify-icon
          icon="lucide:chart-line"
          class="text-2xl shrink-0 mt-0.5 text-chart-3"
        ></iconify-icon>
        <div>
          <div class="font-semibold text-sm">Net Worth</div>
          <p class="text-xs text-muted-foreground mt-0.5">
            Monitor liquid cash, stocks, mutual funds, FDs, EPF/NPS, and
            liabilities.
          </p>
        </div>
      </div>
    </div>
  </section>

  <section
    class="flex flex-col gap-5 items-center text-center py-10 sm:py-16 px-2"
  >
    <img
      src="/screenshot.png"
      alt="Prosper Mint overview"
      class="w-full max-w-4xl rounded-xl border shadow-lg"
    />

    <h2
      class="text-xl sm:text-3xl lg:text-4xl font-semibold tracking-tight mt-4"
    >
      Your Passport to Financial Mastery.
    </h2>

    <p class="text-sm sm:text-base text-muted-foreground max-w-2xl">
      Seamlessly monitor your financial world with Prosper Mint. It transforms
      chaos into clarity, effortlessly handling accounts, expenses, and cash
      flow so you can build smarter financial habits.
    </p>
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
