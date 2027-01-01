<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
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
  import * as NativeSelect from "#lib/components/ui/native-select/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { formatDate } from "#lib/dates.ts";

  let { data, form } = $props();

  let editProfileOpen = $state(false);
  let deleteAccountOpen = $state(false);
  let deleting = $state(false);
  let emailsOpen = $state(false);
  let syncingId = $state(0);
  let disconnectTarget = $state<{ id: number; email: string } | null>(null);

  onMount(() => {
    if (page.url.searchParams.get("gmail") === "connected") {
      emailsOpen = true;
      toast.success("Gmail connected");
    }
  });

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

  // Sync only fills bank and card accounts.
  const canSync = $derived(bankCount + creditCount > 0);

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
      label: "Bank accounts",
      count: bankCount,
      icon: "lucide:landmark",
      href: "/accounts?type=savings",
    },
    {
      label: "Credit cards",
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
      label: "Connected emails",
      count: data.gmailConnections.length,
      icon: "lucide:mail",
      onclick: () => (emailsOpen = true),
    },
  ]);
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
    <p class="mt-1 font-semibold">{data.user?.name || "Set your name"}</p>
    {#if data.user?.email}
      <p
        class="text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
      >
        {data.user.email}
      </p>
    {/if}
  </div>

  <!-- Grouped Settings & Account Actions -->
  <Item.Group
    class="bg-card rounded-xl border shadow-sm gap-0 has-data-[size=sm]:gap-0 overflow-hidden"
  >
    <Item.Root class="rounded-none">
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          class="{props.class} flex-nowrap text-left hover:bg-muted"
          onclick={() => (editProfileOpen = true)}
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
      <Item.Media variant="icon">
        <iconify-icon icon="lucide:contrast" class="text-xl"></iconify-icon>
      </Item.Media>
      <Item.Content>
        <Item.Title>Appearance</Item.Title>
      </Item.Content>
      <Item.Actions>
        <NativeSelect.Root
          size="sm"
          class="-my-1.5"
          aria-label="Appearance"
          bind:value={() => userPrefersMode.current, setMode}
        >
          <NativeSelect.Option value="system">System</NativeSelect.Option>
          <NativeSelect.Option value="light">Light</NativeSelect.Option>
          <NativeSelect.Option value="dark">Dark</NativeSelect.Option>
        </NativeSelect.Root>
      </Item.Actions>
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
      <svelte:element
        this={tile.href ? "a" : "button"}
        href={tile.href}
        type={tile.href ? undefined : "button"}
        role={tile.href ? "link" : "button"}
        onclick={tile.onclick}
        class="bg-card rounded-xl border p-4 text-left shadow-xs hover:bg-muted/50 transition-colors flex flex-col justify-between gap-3"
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
      </svelte:element>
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
      <Modal.Footer>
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
      </Modal.Footer>
    </form>
  </Modal.Content>
</Modal.Root>

<Modal.Root bind:open={emailsOpen}>
  <!-- Focus the modal, not Sync, which would open looking selected. -->
  <Modal.Content
    id="connected-emails"
    class="outline-hidden"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      document.getElementById("connected-emails")?.focus();
    }}
  >
    <Modal.Header>
      <Modal.Title>Connected emails</Modal.Title>
      <Modal.Description>
        {data.gmailConnections.length > 0
          ? "Gmail inboxes synced for statements and transaction alerts."
          : "Connect your Gmail account to scan statement PDFs automatically."}
      </Modal.Description>
    </Modal.Header>
    {#if data.gmailConnections.length > 0}
      <Modal.Body>
        {#each data.gmailConnections as conn (conn.id)}
          <Item.Root variant="outline">
            <Item.Media variant="icon">
              <iconify-icon icon="mdi:gmail" class="text-xl"></iconify-icon>
            </Item.Media>
            <Item.Content class="min-w-0">
              <Item.Title class="break-all">{conn.email}</Item.Title>
              {#if conn.lastSyncedAt}
                <Item.Description>
                  Synced {formatDate(conn.lastSyncedAt)}
                </Item.Description>
              {/if}
            </Item.Content>
            <Item.Actions class="self-start">
              <Badge
                variant={conn.status === "active" ? "success" : "destructive"}
              >
                {conn.status}
              </Badge>
            </Item.Actions>
            <Item.Footer class="justify-end">
              {#if conn.status !== "active"}
                <Button
                  href="/api/gmail/connect?email={encodeURIComponent(
                    conn.email,
                  )}"
                  size="sm"
                >
                  <iconify-icon icon="lucide:refresh-cw"></iconify-icon>
                  Reconnect
                </Button>
              {:else}
                <form
                  action="?/sync"
                  method="post"
                  use:enhance={() => {
                    syncingId = conn.id;
                    return async ({ result, update }) => {
                      await update();
                      // update() only reloads data on success; a failed sync can still flip the connection to 'error'.
                      if (result.type === "failure") await invalidateAll();
                      syncingId = 0;
                    };
                  }}
                >
                  <input type="hidden" name="connectionId" value={conn.id} />
                  <Tooltip.Root disabled={canSync}>
                    <Tooltip.Trigger>
                      {#snippet child({ props })}<span
                          {...props}
                          class="inline-flex"
                        >
                          <Button
                            {...props}
                            variant="outline"
                            size="sm"
                            type="submit"
                            disabled={!canSync || syncingId === conn.id}
                          >
                            {#if syncingId === conn.id}
                              <iconify-icon
                                icon="lucide:loader-circle"
                                class="animate-spin"
                              ></iconify-icon>
                              Syncing...
                            {:else}
                              <iconify-icon icon="lucide:refresh-cw"
                              ></iconify-icon>
                              Sync
                            {/if}
                          </Button>
                        </span>{/snippet}
                    </Tooltip.Trigger><Tooltip.Content collisionPadding={8}>
                      Add an account first
                    </Tooltip.Content>
                  </Tooltip.Root>
                </form>
              {/if}
              <Button
                variant="destructive"
                size="sm"
                type="button"
                onclick={() =>
                  (disconnectTarget = { id: conn.id, email: conn.email })}
              >
                Disconnect
              </Button>
            </Item.Footer>
          </Item.Root>
        {/each}
      </Modal.Body>
    {/if}
    <Modal.Footer>
      <Button
        href="/api/gmail/connect"
        variant={data.gmailConnections.length > 0 ? "outline" : "default"}
        class="w-full"
      >
        <iconify-icon
          icon={data.gmailConnections.length > 0 ? "lucide:plus" : "mdi:gmail"}
        ></iconify-icon>
        {data.gmailConnections.length > 0
          ? "Connect another email"
          : "Connect Gmail"}
      </Button>
    </Modal.Footer>
  </Modal.Content>
</Modal.Root>

<Modal.Root
  open={!!disconnectTarget}
  onOpenChange={(open) => {
    if (!open) disconnectTarget = null;
  }}
>
  <Modal.Content class="sm:max-w-sm">
    {#if disconnectTarget}
      <Modal.Header>
        <Modal.Title>Disconnect {disconnectTarget.email}?</Modal.Title>
        <Modal.Description>
          Your accounts and transactions stay, but this Gmail will no longer be
          synced.
        </Modal.Description>
      </Modal.Header>
      <form
        action="?/disconnectGmail"
        method="post"
        use:enhance={() => {
          disconnectTarget = null;
        }}
      >
        <input type="hidden" name="connectionId" value={disconnectTarget.id} />
        <Modal.Footer>
          <Button
            type="button"
            variant="outline"
            onclick={() => (disconnectTarget = null)}
          >
            Cancel
          </Button>
          <Button type="submit" variant="destructive">Disconnect</Button>
        </Modal.Footer>
      </form>
    {/if}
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
      </Modal.Description>
    </Modal.Header>
    <Modal.Body>
      <form
        class="flex flex-col gap-3.5"
        action="?/update"
        method="post"
        onfocusout={(e) => {
          // not onchange: date inputs fire it while the year is still being typed
          const { name, value } = e.target as HTMLInputElement;
          const saved = data.user?.[name as "name" | "dob" | "phone"] ?? "";
          if (name && value !== saved) e.currentTarget.requestSubmit();
        }}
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
          <Label for="profile-dob">Date of birth</Label>
          <Input
            id="profile-dob"
            type="date"
            name="dob"
            value={data.user?.dob ?? ""}
          />
        </div>

        <div class="flex flex-col gap-1">
          <Label for="profile-phone">Registered mobile</Label>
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
        </div>
      </form>
    </Modal.Body>
  </Modal.Content>
</Modal.Root>
