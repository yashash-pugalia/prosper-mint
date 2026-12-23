<script lang="ts">
  import { enhance } from "$app/forms";
  import { setMode, userPrefersMode } from "mode-watcher";
  import { toast } from "svelte-sonner";
  import * as Avatar from "#lib/components/ui/avatar/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  let { data, form } = $props();

  let editProfileOpen = $state(false);

  $effect(() => {
    if (form?.message) toast(form.message);
  });

  const bankCount = $derived(
    data.accounts.filter((a) => a.type === "savings").length,
  );
  const creditCount = $derived(
    data.accounts.filter((a) => a.type === "credit").length,
  );
  const cashCount = $derived(
    data.accounts.filter((a) => a.type === "cash").length,
  );

  const pdfUnlockConfigured = $derived(
    Boolean(data.user?.dob || data.user?.phone),
  );

  const totalTxns = $derived(data.txnStats.total);
  const taggedPct = $derived(
    totalTxns > 0 ? Math.round((data.txnStats.tagged / totalTxns) * 100) : 0,
  );
  const merchantPct = $derived(
    totalTxns > 0
      ? Math.round((data.txnStats.withMerchant / totalTxns) * 100)
      : 0,
  );

  const summaryTiles = $derived([
    {
      label: "Bank Accounts",
      count: bankCount,
      icon: "lucide:landmark",
      href: "/accounts?type=savings",
    },
    {
      label: "Credit Cards",
      count: creditCount,
      icon: "lucide:credit-card",
      href: "/accounts?type=credit",
    },
    {
      label: "Cash",
      count: cashCount,
      icon: "lucide:banknote",
      href: "/accounts?type=cash",
    },
    {
      label: "Connected Emails",
      count: data.gmailConnections.length,
      icon: "lucide:mail",
      href: "/accounts",
    },
  ]);

  function cycleTheme() {
    const order = ["system", "light", "dark"] as const;
    const current = (userPrefersMode.current ??
      "system") as (typeof order)[number];
    const next = order[(order.indexOf(current) + 1) % order.length];
    setMode(next);
  }
</script>

<div class="max-w-lg mx-auto py-3 sm:py-6 flex flex-col gap-5">
  <!-- Centered Fold-style Profile Header -->
  <div class="flex flex-col items-center text-center gap-2 pt-1">
    <Avatar.Root class="size-20">
      <Avatar.Fallback class="text-2xl font-bold">
        {(data.user?.name?.[0] ?? data.user?.email?.[0] ?? "U").toUpperCase()}
      </Avatar.Fallback>
    </Avatar.Root>
    <Button
      variant="outline"
      class="mt-1 rounded-full"
      onclick={() => (editProfileOpen = true)}
    >
      <span>{data.user?.name || "Set your name"}</span>
      <iconify-icon
        icon="lucide:chevron-right"
        class="text-base text-muted-foreground"
      ></iconify-icon>
    </Button>
    {#if data.user?.email}
      <p
        class="text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
      >
        {data.user.email}
      </p>
    {/if}
  </div>

  <!-- Grouped Settings & Account Actions -->
  <div class="bg-card rounded-xl border shadow-sm divide-y overflow-hidden">
    <button
      type="button"
      onclick={() => (editProfileOpen = true)}
      class="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
    >
      <div class="flex items-center gap-3 min-w-0">
        <iconify-icon
          icon="lucide:id-card"
          class="text-xl text-muted-foreground shrink-0"
        ></iconify-icon>
        <div class="min-w-0">
          <div class="text-sm font-medium">Profile</div>
          <div class="text-[11px] text-muted-foreground truncate">
            Complete DOB & mobile to auto-unlock password-protected statements
          </div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <Badge
          variant="secondary"
          class={pdfUnlockConfigured
            ? "bg-success/15 text-success text-[10px]"
            : "bg-warning/15 text-warning text-[10px]"}
        >
          {pdfUnlockConfigured ? "Configured" : "Setup"}
        </Badge>
        <iconify-icon
          icon="lucide:chevron-right"
          class="text-lg text-muted-foreground"
        ></iconify-icon>
      </div>
    </button>

    <a
      href="/accounts"
      class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
    >
      <div class="flex items-center gap-3 min-w-0">
        <iconify-icon
          icon="mdi:gmail"
          class="text-xl text-muted-foreground shrink-0"
        ></iconify-icon>
        <span class="text-sm font-medium">Gmail Sync</span>
      </div>
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="text-xs text-muted-foreground truncate max-w-44">
          {data.gmailConnections[0]?.email ?? "Not connected"}
        </span>
        <iconify-icon
          icon="lucide:chevron-right"
          class="text-lg text-muted-foreground shrink-0"
        ></iconify-icon>
      </div>
    </a>

    <button
      type="button"
      onclick={cycleTheme}
      class="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
    >
      <div class="flex items-center gap-3">
        <iconify-icon
          icon="lucide:contrast"
          class="text-xl text-muted-foreground shrink-0"
        ></iconify-icon>
        <span class="text-sm font-medium">Appearance</span>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-muted-foreground capitalize">
          {userPrefersMode.current ?? "system"}
        </span>
        <iconify-icon
          icon="lucide:chevron-right"
          class="text-lg text-muted-foreground"
        ></iconify-icon>
      </div>
    </button>

    <a
      href="/logout"
      class="flex items-center justify-between gap-3 px-4 py-3.5 text-destructive hover:bg-destructive/5 transition-colors"
    >
      <div class="flex items-center gap-3">
        <iconify-icon icon="lucide:log-out" class="text-xl shrink-0"
        ></iconify-icon>
        <span class="text-sm font-medium">Logout</span>
      </div>
      <iconify-icon
        icon="lucide:chevron-right"
        class="text-lg text-muted-foreground"
      ></iconify-icon>
    </a>
  </div>

  <!-- 2-Column Summary Grid -->
  <div class="grid grid-cols-2 gap-3">
    {#each summaryTiles as tile}
      <a
        href={tile.href}
        class="bg-card rounded-xl border p-4 shadow-xs hover:bg-muted/50 transition-colors flex flex-col justify-between gap-3"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="w-8 h-8 rounded-xl bg-muted/80 grid place-items-center">
            <iconify-icon icon={tile.icon} class="text-lg text-muted-foreground"
            ></iconify-icon>
          </div>
          <span class="text-xl font-bold tabular-nums">{tile.count}</span>
        </div>
        <span class="text-xs font-medium text-muted-foreground">
          {tile.label}
        </span>
      </a>
    {/each}
  </div>

  <!-- Statistics Section -->
  <section class="flex flex-col gap-2.5">
    <div class="flex items-center justify-between px-1">
      <h2 class="text-sm font-semibold text-muted-foreground">Statistics</h2>
      <span class="text-[11px] text-muted-foreground tabular-nums">
        {totalTxns} transaction{totalTxns === 1 ? "" : "s"}
      </span>
    </div>

    <div class="bg-card rounded-xl border shadow-sm divide-y overflow-hidden">
      <a
        href={taggedPct < 100 && totalTxns > 0
          ? "/transactions?untagged=1"
          : "/transactions"}
        class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
      >
        <div class="flex items-center gap-3.5">
          <div
            class="w-10 h-10 rounded-full bg-success/15 text-success grid place-items-center shrink-0"
          >
            <iconify-icon icon="lucide:tag" class="text-xl"></iconify-icon>
          </div>
          <div>
            <div class="text-lg font-bold tabular-nums leading-tight">
              {taggedPct}%
            </div>
            <div class="text-xs text-muted-foreground">Transactions tagged</div>
          </div>
        </div>
        <iconify-icon
          icon="lucide:chevron-right"
          class="text-lg text-muted-foreground shrink-0"
        ></iconify-icon>
      </a>

      <a
        href={merchantPct < 100 && totalTxns > 0
          ? "/transactions?noMerchant=1"
          : "/transactions"}
        class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
      >
        <div class="flex items-center gap-3.5">
          <div
            class="w-10 h-10 rounded-full bg-muted grid place-items-center shrink-0"
          >
            <iconify-icon
              icon="lucide:store"
              class="text-xl text-muted-foreground"
            ></iconify-icon>
          </div>
          <div>
            <div class="text-lg font-bold tabular-nums leading-tight">
              {merchantPct}%
            </div>
            <div class="text-xs text-muted-foreground">
              Transactions have merchants
            </div>
          </div>
        </div>
        <iconify-icon
          icon="lucide:chevron-right"
          class="text-lg text-muted-foreground shrink-0"
        ></iconify-icon>
      </a>
    </div>
  </section>
</div>

<!-- Edit Profile Drawer/Modal -->
<Dialog.Root bind:open={editProfileOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>Profile</Dialog.Title>
      <Dialog.Description>
        Completing your name, date of birth, and registered mobile number helps
        auto-unlock password-protected statements for most supported banks.
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="flex flex-col gap-3.5"
      action="?/update"
      method="post"
      onchange={(e) => e.currentTarget.requestSubmit()}
      use:enhance={() =>
        async ({ update }) => {
          await update({ reset: false });
        }}
    >
      <div class="flex flex-col gap-1">
        <Label for="profile-email">Email</Label>
        <Input
          id="profile-email"
          type="email"
          value={data.user?.email ?? ""}
          disabled
        />
      </div>

      <div class="flex flex-col gap-1">
        <Label for="profile-name">Name</Label>
        <Input
          id="profile-name"
          type="text"
          name="name"
          value={data.user?.name ?? ""}
          required
        />
      </div>

      <div class="flex flex-col gap-1">
        <Label for="profile-dob">Date of Birth</Label>
        <Input
          id="profile-dob"
          type="date"
          name="dob"
          value={data.user?.dob ?? ""}
        />
        <span class="text-[11px] text-muted-foreground">
          Helps auto-unlock password-protected statements for most supported
          banks.
        </span>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="profile-phone">Registered Mobile</Label>
        <Input
          id="profile-phone"
          type="tel"
          inputmode="numeric"
          pattern={"[0-9]{10}"}
          maxlength={10}
          name="phone"
          value={data.user?.phone ?? ""}
          placeholder="e.g. 9876512345"
        />
        <span class="text-[11px] text-muted-foreground">
          Helps auto-unlock password-protected statements for most supported
          banks.
        </span>
      </div>

      <div class="flex justify-end mt-1">
        <Button
          type="button"
          variant="outline"
          onclick={() => (editProfileOpen = false)}
        >
          Done
        </Button>
      </div>
    </form>
  </Dialog.Content>
</Dialog.Root>
