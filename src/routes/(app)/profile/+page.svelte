<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { setMode, userPrefersMode } from "mode-watcher";
  import { toast } from "svelte-sonner";
  import * as Modal from "#lib/components/modal/index.js";
  import * as Avatar from "#lib/components/ui/avatar/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Item from "#lib/components/ui/item/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  let { data, form } = $props();

  let editProfileOpen = $state(false);
  let googleProfile = $state<{ dob: string; phone: string } | null>(null);
  let deleteAccountOpen = $state(false);
  let deleting = $state(false);

  $effect(() => {
    if (form?.message) toast(form.message);
  });

  onMount(() => {
    if (page.url.searchParams.get("welcome") !== "1") return;
    googleProfile = data.googleProfile;
    const url = new URL(page.url.href);
    url.searchParams.delete("welcome");
    void goto(url, { state: page.state, shallow: true, replace: true });
    editProfileOpen = true;
  });

  function openProfileEditor() {
    googleProfile = null;
    editProfileOpen = true;
  }

  const bankCount = $derived(
    data.accounts.filter((a) => a.type === "savings").length,
  );
  const creditCount = $derived(
    data.accounts.filter((a) => a.type === "credit").length,
  );
  const cashCount = $derived(
    data.accounts.filter((a) => a.type === "cash").length,
  );

  const profileComplete = $derived(
    Boolean(data.user?.name && data.user?.dob && data.user?.phone),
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

<svelte:head>
  <title>Profile | Prosper Mint</title>
</svelte:head>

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
      onclick={openProfileEditor}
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
  <Item.Group class="bg-card rounded-xl border shadow-sm gap-0 overflow-hidden">
    <Item.Root class="rounded-none">
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          class="{props.class} flex-nowrap text-left hover:bg-muted"
          onclick={openProfileEditor}
        >
          <Item.Media variant="icon">
            <iconify-icon icon="lucide:id-card" class="text-xl"></iconify-icon>
          </Item.Media>
          <Item.Content>
            <Item.Title>Profile</Item.Title>
          </Item.Content>
          <Item.Actions>
            {#if profileComplete}
              <Badge variant="success">Complete</Badge>
            {:else}
              <Badge variant="warning">
                <iconify-icon icon="lucide:triangle-alert"></iconify-icon>
                Incomplete
              </Badge>
            {/if}
            <iconify-icon icon="lucide:chevron-right" class="text-lg"
            ></iconify-icon>
          </Item.Actions>
        </button>
      {/snippet}
    </Item.Root>
    <Item.Separator class="my-0" />
    <Item.Root class="rounded-none">
      {#snippet child({ props })}
        <a {...props} href="/accounts">
          <Item.Media variant="icon">
            <iconify-icon icon="mdi:gmail" class="text-xl"></iconify-icon>
          </Item.Media>
          <Item.Content>
            <Item.Title>Gmail Sync</Item.Title>
          </Item.Content>
          <Item.Actions>
            <span class="text-xs text-muted-foreground truncate max-w-44">
              {data.gmailConnections[0]?.email ?? "Not connected"}
            </span>
            <iconify-icon icon="lucide:chevron-right" class="text-lg"
            ></iconify-icon>
          </Item.Actions>
        </a>
      {/snippet}
    </Item.Root>
    <Item.Separator class="my-0" />
    <Item.Root class="rounded-none">
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          class="{props.class} text-left hover:bg-muted"
          onclick={cycleTheme}
        >
          <Item.Media variant="icon">
            <iconify-icon icon="lucide:contrast" class="text-xl"></iconify-icon>
          </Item.Media>
          <Item.Content>
            <Item.Title>Appearance</Item.Title>
          </Item.Content>
          <Item.Actions>
            <span class="text-xs text-muted-foreground capitalize">
              {userPrefersMode.current ?? "system"}
            </span>
            <iconify-icon icon="lucide:chevron-right" class="text-lg"
            ></iconify-icon>
          </Item.Actions>
        </button>
      {/snippet}
    </Item.Root>
    <Item.Separator class="my-0" />
    <Item.Root class="rounded-none text-destructive">
      {#snippet child({ props })}
        <a {...props} href="/logout">
          <Item.Media variant="icon">
            <iconify-icon icon="lucide:log-out" class="text-xl"></iconify-icon>
          </Item.Media>
          <Item.Content>
            <Item.Title>Logout</Item.Title>
          </Item.Content>
          <Item.Actions>
            <iconify-icon icon="lucide:chevron-right" class="text-lg"
            ></iconify-icon>
          </Item.Actions>
        </a>
      {/snippet}
    </Item.Root>
  </Item.Group>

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

    <Item.Group
      class="bg-card rounded-xl border shadow-sm gap-0 overflow-hidden"
    >
      <Item.Root class="rounded-none">
        {#snippet child({ props })}
          <a
            {...props}
            href={taggedPct < 100 && totalTxns > 0
              ? "/transactions?untagged=1"
              : "/transactions"}
          >
            <Item.Media variant="icon">
              <iconify-icon icon="lucide:tag" class="text-xl"></iconify-icon>
            </Item.Media>
            <Item.Content>
              <Item.Title>Transactions tagged</Item.Title>
            </Item.Content>
            <Item.Actions>
              <span class="text-sm tabular-nums">{taggedPct}%</span>
              <iconify-icon icon="lucide:chevron-right" class="text-lg"
              ></iconify-icon>
            </Item.Actions>
          </a>
        {/snippet}
      </Item.Root>
      <Item.Separator class="my-0" />
      <Item.Root class="rounded-none">
        {#snippet child({ props })}
          <a
            {...props}
            href={merchantPct < 100 && totalTxns > 0
              ? "/transactions?noMerchant=1"
              : "/transactions"}
          >
            <Item.Media variant="icon">
              <iconify-icon icon="lucide:store" class="text-xl"></iconify-icon>
            </Item.Media>
            <Item.Content>
              <Item.Title>Transactions have merchants</Item.Title>
            </Item.Content>
            <Item.Actions>
              <span class="text-sm tabular-nums">{merchantPct}%</span>
              <iconify-icon icon="lucide:chevron-right" class="text-lg"
              ></iconify-icon>
            </Item.Actions>
          </a>
        {/snippet}
      </Item.Root>
    </Item.Group>
  </section>

  <Button variant="destructive" onclick={() => (deleteAccountOpen = true)}>
    Delete my account
  </Button>
</div>

<Modal.Root bind:open={deleteAccountOpen}>
  <!-- No closing while deleting: it would not stop the delete. -->
  <Modal.Content disableClosing={deleting}>
    <Modal.Header>
      <Modal.Title>Delete your account?</Modal.Title>
      <Modal.Description>
        This permanently deletes your profile, accounts, transactions, statement
        files and Gmail connections. It cannot be undone.
      </Modal.Description>
    </Modal.Header>
    <form
      class="flex justify-end gap-2"
      action="?/deleteAccount"
      method="post"
      use:enhance={() => {
        deleting = true;
        return async ({ update }) => {
          await update();
          deleting = false;
        };
      }}
    >
      <Button
        type="button"
        variant="outline"
        disabled={deleting}
        onclick={() => (deleteAccountOpen = false)}
      >
        Cancel
      </Button>
      <Button type="submit" variant="destructive" disabled={deleting}>
        {deleting ? "Deleting…" : "Delete account"}
      </Button>
    </form>
  </Modal.Content>
</Modal.Root>

<!-- Edit Profile Drawer/Modal -->
<Modal.Root bind:open={editProfileOpen}>
  <Modal.Content>
    <Modal.Header>
      <Modal.Title>Profile</Modal.Title>
      <Modal.Description>
        Helps auto-unlock password-protected statements for most supported
        banks.
        {#if googleProfile}
          Check the details from Google before saving, especially whether the
          mobile number is registered with your bank.
        {/if}
      </Modal.Description>
    </Modal.Header>
    <form
      class="flex flex-col gap-3.5"
      action="?/update"
      method="post"
      onfocusout={(e) => {
        if (googleProfile) return;
        // not onchange: date inputs fire it while the year is still being typed
        const { name, value } = e.target as HTMLInputElement;
        const saved = data.user?.[name as "name" | "dob" | "phone"] ?? "";
        if (name && value !== saved) e.currentTarget.requestSubmit();
      }}
      use:enhance={() =>
        async ({ result, update }) => {
          await update({ reset: false });
          if (googleProfile && result.type === "success")
            editProfileOpen = false;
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
          value={data.user?.dob ?? googleProfile?.dob ?? ""}
        />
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
          value={data.user?.phone ?? googleProfile?.phone ?? ""}
          placeholder="e.g. 9876512345"
        />
      </div>

      <div class="flex justify-end gap-2 mt-1">
        <Button
          type="button"
          variant="outline"
          onclick={() => (editProfileOpen = false)}
        >
          Done
        </Button>
        {#if googleProfile}
          <Button type="submit">Save</Button>
        {/if}
      </div>
    </form>
  </Modal.Content>
</Modal.Root>
