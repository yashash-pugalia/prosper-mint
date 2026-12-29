<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { type SubmitFunction, enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import { toast } from "svelte-sonner";
  import BankLogo from "#lib/components/BankLogo.svelte";
  import TransactionItem from "#lib/components/TransactionItem.svelte";
  import * as Modal from "#lib/components/modal/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { formatDate, indiaDayStart } from "#lib/dates.ts";
  import { formatInr, isPaid } from "#lib/index.ts";
  import {
    ALL_STATEMENTS_QUERY,
    STATEMENT_PROVIDERS,
  } from "#lib/institutions.ts";
  import { SUPPORT_EMAIL } from "#lib/support.ts";

  let { data, form } = $props();

  let uploadPdfModalOpen = $state(false);
  let addAccountOpen = $state(false);
  let addStep = $state<"provider" | "email" | "loading" | "results">(
    "provider",
  );
  let selectedProviderId = $state("ALL");
  let selectedConnectionId = $state(0);
  let cashModalOpen = $state(false);
  let editAccountModalOpen = $state(false);
  let disconnectTarget = $state<{ id: number; email: string } | null>(null);
  let deleteTarget = $state<AccountRow | null>(null);
  let autoDiscoverForm: HTMLFormElement;
  let accountTypeFilter = $state<"all" | "savings" | "credit" | "cash">("all");

  const PROVIDERS = [
    {
      id: "ALL",
      label: "All Supported Banks & Cards",
      supports: [],
      beta: [] as string[],
      query: ALL_STATEMENTS_QUERY,
    },
    ...STATEMENT_PROVIDERS,
  ];
  const selectedProvider = $derived(
    PROVIDERS.find((p) => p.id === selectedProviderId) ?? PROVIDERS[0],
  );
  const selectedConnection = $derived(
    data.gmailConnections.find((c) => c.id === selectedConnectionId) ??
      data.gmailConnections[0] ??
      null,
  );

  let dob = $state(untrack(() => data.user?.dob ?? ""));
  let phone = $state(untrack(() => data.user?.phone ?? ""));
  let customPassword = $state("");
  let emailPasswords = $state<Record<string, string>>({});
  let clearPdfPassword = $state(false);
  let selectedAccountId = $state(0);
  let deletingAccountIds = $state<number[]>([]);
  const RECENT_TXN_COUNT = 5;

  type AccountRow = (typeof data.accounts)[number];
  let editingAccount = $state<AccountRow | null>(null);

  type DiscoveredAccount = {
    type: "savings" | "credit";
    institution: string;
    accountNo: string;
    balance: number;
    creditLimit: number | null;
    productName: string | null;
    minimumDue: number | null;
    dueDate: string | null;
    periodEnd: string | null;
    periodStart?: string | null;
    label: string;
    sourceSubject: string;
    alreadyAdded: boolean;
    gmailMessageId?: string;
    gmailConnectionId?: number;
    filename?: string;
    stagedStorageKey?: string | null;
    sha256?: string | null;
    extraStatements?: {
      periodEnd: string | null;
      periodStart?: string | null;
      gmailMessageId?: string;
      gmailConnectionId?: number;
      filename?: string;
    }[];
    transactions: {
      date: string;
      description: string;
      merchant: string;
      amount: number;
      tag?: string | null;
      excludeFromCashflow?: boolean;
    }[];
  };
  let discovery = $state<{
    connectionId: number;
    connectionEmail: string;
    query: string;
    emailCount: number;
    needsDobOrPassword: boolean;
    accounts: DiscoveredAccount[];
    lockedSubjects: string[];
    lockedItems: { id: string; subject: string; institution: string | null }[];
    lockedHints?: string[];
    errors: string[];
  } | null>(null);
  let lastConfirmedKey = $state("");
  let confirmingKeys = $state<string[]>([]);
  let discovering = $state(false);
  let syncingId = $state(0);
  let openingPdfId = $state(0);

  async function openStatementPdf(cycleId: number) {
    if (openingPdfId === cycleId) return;
    openingPdfId = cycleId;
    // Open blank tab synchronously on click so browsers don't popup-block after await.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const res = await fetch(`/api/statements/${cycleId}?format=json`);
      if (!res.ok) throw new Error(await res.text());

      const { url } = (await res.json()) as { url: string };

      if (tab) tab.location.href = url;
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      tab?.close();
      toast.error(
        err instanceof Error ? err.message : "Failed to open statement PDF",
      );
    } finally {
      openingPdfId = 0;
    }
  }

  const typeLabel: Record<string, string> = {
    savings: "Bank",
    credit: "Credit",
    cash: "Cash",
  };

  const accounts = $derived(
    data.accounts.filter((a) => !deletingAccountIds.includes(a.id)),
  );
  const bankAccounts = $derived(accounts.filter((a) => a.type === "savings"));
  const creditCards = $derived(accounts.filter((a) => a.type === "credit"));
  const cashAccounts = $derived(accounts.filter((a) => a.type === "cash"));
  const visibleAccounts = $derived(
    accountTypeFilter === "all"
      ? accounts
      : accounts.filter((a) => a.type === accountTypeFilter),
  );
  const activeAccount = $derived(
    visibleAccounts.find((a) => a.id === selectedAccountId) ??
      visibleAccounts[0] ??
      null,
  );
  const activeAccountTxns = $derived(
    activeAccount
      ? data.accountTransactions.filter((t) => t.accountId === activeAccount.id)
      : [],
  );
  const recentTxns = $derived(activeAccountTxns.slice(0, RECENT_TXN_COUNT));
  const activeCardCycles = $derived(
    activeAccount?.type === "credit"
      ? data.cardCycles.filter((c) => c.accountId === activeAccount.id)
      : [],
  );
  // cardCycles is ordered newest first, so the first cycle seen per account is the latest.
  const latestCycleByAccount = $derived(
    data.cardCycles.reduce(
      (m, c) => (m.has(c.accountId) ? m : m.set(c.accountId, c)),
      new Map<number, (typeof data.cardCycles)[number]>(),
    ),
  );
  const activeLatestCycle = $derived(
    activeAccount ? latestCycleByAccount.get(activeAccount.id) : undefined,
  );
  // A statement counts as outstanding until its cycle is marked paid (the card balance doesn't change on mark-paid).
  const unpaidCycle = $derived(
    activeAccount?.type === "credit" &&
      activeLatestCycle &&
      !isPaid(activeLatestCycle)
      ? activeLatestCycle
      : null,
  );
  // "Dec 1st", as Fold labels the unbilled tile (the statement date; spend after it is unbilled).
  const sinceLabel = (ymd: string) => {
    const day = Number(ymd.slice(8));
    const suffix =
      day % 10 === 1 && day !== 11
        ? "st"
        : day % 10 === 2 && day !== 12
          ? "nd"
          : day % 10 === 3 && day !== 13
            ? "rd"
            : "th";
    return `${new Date(`${ymd}T00:00:00Z`).toLocaleString("en-IN", { timeZone: "UTC", month: "short" })} ${day}${suffix}`;
  };
  const billedDue = $derived(
    unpaidCycle
      ? Math.max(
          0,
          (unpaidCycle.statementBalance ?? 0) - unpaidCycle.amountPaid,
        )
      : 0,
  );
  // A card's balance is everything owed, so what isn't billed is the rest.
  const unbilled = $derived((activeAccount?.balance ?? 0) - billedDue);
  // shortcut: next statement = one month after the latest one ended; the card's real statement day would make it exact.
  const nextStatement = $derived.by(() => {
    const end = activeLatestCycle?.periodEnd;
    if (!end) return null;
    const [y, m, d] = end.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const date = new Date(Date.UTC(y, m, Math.min(d, lastDay)))
      .toISOString()
      .slice(0, 10);
    return {
      date,
      daysLeft: Math.ceil(
        (indiaDayStart(date).getTime() - Date.now()) / 86_400_000,
      ),
    };
  });
  let linkCycleId = $state<number | null>(null);
  const linkCycle = $derived(
    data.cardCycles.find((c) => c.id === linkCycleId) ?? null,
  );
  // Unlinked 'Credit Bill' debits from savings accounts since the cycle started, plus any already linked here (so they can be unlinked), closest to the amount due first.
  const linkCandidates = $derived.by(() => {
    const cycle = linkCycle;
    if (!cycle) return [];
    const bill = cycle.statementBalance ?? 0;
    const linked = (t: (typeof data.accountTransactions)[number]) =>
      Number(t.linkedStatementId === cycle.id);
    const gap = (t: (typeof data.accountTransactions)[number]) =>
      Math.abs(Math.abs(t.amount) - bill);
    return (
      data.accountTransactions
        .filter(
          (t) =>
            linked(t) ||
            (t.tag === "Credit Bill" &&
              t.amount < 0 &&
              bankAccounts.some((a) => a.id === t.accountId) &&
              t.linkedStatementId === null &&
              (!cycle.periodStart ||
                new Date(t.createdAt) >=
                  new Date(`${cycle.periodStart}T00:00:00`))),
        )
        // Linked first, then closest to the bill amount.
        .sort((a, b) => linked(b) - linked(a) || gap(a) - gap(b))
        .slice(0, 30)
    );
  });
  const activeSavingsStatements = $derived(
    activeAccount?.type === "savings"
      ? data.cardCycles.filter((c) => c.accountId === activeAccount.id)
      : [],
  );

  function selectAccount(id: number) {
    selectedAccountId = id;
  }

  const deleteAccount: SubmitFunction = ({
    formData,
    formElement,
    submitter,
  }) => {
    const action =
      submitter?.getAttribute("formaction") ??
      formElement.getAttribute("action");
    if (!action?.endsWith("/delete")) return;
    const id = Number(formData.get("id"));
    if (id) deletingAccountIds = [...deletingAccountIds, id];
    return async ({ update }) => {
      try {
        await update();
      } finally {
        if (id)
          deletingAccountIds = deletingAccountIds.filter(
            (deletingId) => deletingId !== id,
          );
      }
    };
  };

  $effect(() => {
    if (form?.message) toast(form.message);
  });
  $effect(() => {
    if (form?.discovery) {
      discovery = form.discovery;
      lastConfirmedKey = "";
      discovering = false;
      uploadPdfModalOpen = false;
      addStep = "results";
      addAccountOpen = true;
    }
  });
  $effect(() => {
    if (form?.confirmedAccount && discovery) {
      const confirmed = form.confirmedAccount;
      const key = `${confirmed.type}:${confirmed.institution}:${confirmed.accountNo}`;
      if (key !== lastConfirmedKey) {
        lastConfirmedKey = key;
        discovery = {
          ...discovery,
          accounts: discovery.accounts.filter(
            (a) => `${a.type}:${a.institution}:${a.accountNo}` !== key,
          ),
        };
      }
    }
  });

  let cancelMoveForm = $state<HTMLFormElement>();

  function openEditAccount(account: AccountRow) {
    editingAccount = { ...account };
    clearPdfPassword = false;
    editAccountModalOpen = true;
  }

  function openAddAccountFlow() {
    addStep = "provider";
    addAccountOpen = true;
  }

  onMount(() => {
    const urlType = page.url.searchParams.get("type");
    if (urlType === "savings" || urlType === "credit" || urlType === "cash") {
      accountTypeFilter = urlType;
    }
    if (page.url.searchParams.get("gmail") === "connected") {
      toast.success("Gmail connected");
    }
    if (
      page.url.searchParams.get("discover") === "1" &&
      data.gmailConnections.length > 0
    ) {
      discovering = true;
      addStep = "loading";
      addAccountOpen = true;
      autoDiscoverForm?.requestSubmit();
    }
  });
</script>

<svelte:head>
  <title>Accounts | Prosper Mint</title>
</svelte:head>

<div class="flex flex-col gap-6 py-2">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="text-2xl font-bold tracking-tight">Accounts</h1>
      <p class="text-xs text-muted-foreground mt-0.5">
        Gmail sync, bank accounts, credit card cycles, and cash on hand
      </p>
    </div>
    <Button size="sm" onclick={openAddAccountFlow}>
      <iconify-icon icon="lucide:plus" class="text-lg"></iconify-icon>
      Add Account
    </Button>
  </div>

  {#if data.gmailConnections.length > 0}
    <div class="flex flex-col gap-2">
      {#each data.gmailConnections as conn}
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-2.5 shadow-sm"
        >
          <div class="flex flex-wrap items-center gap-2.5">
            <iconify-icon
              icon="lucide:mail"
              class="text-lg text-muted-foreground"
            ></iconify-icon>
            <span class="font-medium text-sm">{conn.email}</span>
            <Badge
              variant={conn.status === "active" ? "secondary" : "destructive"}
              class={conn.status === "active"
                ? "bg-success/15 text-success"
                : ""}
            >
              {conn.status}
            </Badge>
            {#if conn.lastSyncedAt}
              <span class="text-[11px] text-muted-foreground">
                Synced {formatDate(conn.lastSyncedAt)}
              </span>
            {/if}
          </div>
          <div class="flex flex-wrap items-center gap-2">
            {#if conn.status !== "active"}
              <Button
                href="/api/gmail/connect?email={encodeURIComponent(conn.email)}"
                size="xs"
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
                <Tooltip.Root disabled={data.hasAccounts}>
                  <Tooltip.Trigger>
                    {#snippet child({ props })}<span
                        {...props}
                        class="inline-flex"
                      >
                        <Button
                          {...props}
                          variant="secondary"
                          size="xs"
                          type="submit"
                          disabled={!data.hasAccounts || syncingId === conn.id}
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
              variant="ghost"
              size="xs"
              class="text-destructive"
              type="button"
              onclick={() =>
                (disconnectTarget = { id: conn.id, email: conn.email })}
            >
              Disconnect
            </Button>
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <!-- Unified Single-Select Account Strip (Bank Accounts, Credit Cards, Cash) -->
  {#if accounts.length === 0}
    <div
      class="bg-card rounded-xl border p-6 text-sm text-muted-foreground shadow-sm"
    >
      No accounts added yet. Connect Gmail, upload a statement PDF, or add cash
      on hand.
    </div>
  {:else}
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div
          class="inline-flex items-center gap-1 bg-card border rounded-xl p-1 shadow-xs overflow-x-auto max-w-full"
        >
          {#each [{ value: "all", label: `All (${accounts.length})` }, { value: "savings", label: `Banks (${bankAccounts.length})` }, { value: "credit", label: `Cards (${creditCards.length})` }, { value: "cash", label: `Cash (${cashAccounts.length})` }] as tab}
            {@const active = accountTypeFilter === tab.value}
            <Button
              size="xs"
              variant={active ? "default" : "ghost"}
              type="button"
              onclick={() => {
                accountTypeFilter = tab.value as typeof accountTypeFilter;
              }}
            >
              {tab.label}
            </Button>
          {/each}
        </div>
        <span class="hidden sm:inline text-xs text-muted-foreground">
          Select an account to view details & transactions
        </span>
      </div>

      {#if visibleAccounts.length === 0}
        <div
          class="bg-card rounded-xl border p-5 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-3"
        >
          <span>No accounts in this category yet.</span>
          <Button size="xs" variant="outline" onclick={openAddAccountFlow}>
            <iconify-icon icon="lucide:plus"></iconify-icon>
            Add Account
          </Button>
        </div>
      {:else}
        <div
          class="flex gap-2.5 overflow-x-auto bg-card/80 border rounded-xl p-2 shadow-sm"
        >
          {#each visibleAccounts as acc (acc.id)}
            {@const isSelected = activeAccount?.id === acc.id}
            {@const latest = latestCycleByAccount.get(acc.id)}
            {@const hasDue =
              acc.type === "credit" && !!latest && !isPaid(latest)}
            <button
              type="button"
              onclick={() => selectAccount(acc.id)}
              class="relative flex flex-col justify-between min-w-48 max-w-60 p-3 rounded-xl border text-left transition-colors duration-100 shrink-0 {isSelected
                ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                : 'bg-card hover:bg-muted/70'} {acc.status === 'closed' &&
              !isSelected
                ? 'opacity-60'
                : ''}"
            >
              <div class="flex items-center justify-between gap-2 w-full">
                <div class="flex items-center gap-1.5 min-w-0">
                  <BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
                  <span
                    class="text-[11px] font-medium uppercase tracking-wide text-current/70 truncate"
                  >
                    {acc.institution}
                  </span>
                </div>
                {#if acc.type === "savings" || acc.type === "credit"}
                  <span class="font-mono text-xs text-current/70 shrink-0">
                    **{acc.accountNo.slice(-4)}
                  </span>
                {/if}
              </div>
              <div class="font-semibold text-sm mt-2 truncate">
                {acc.productName ||
                  (acc.type === "credit"
                    ? "Credit Card"
                    : acc.type === "savings"
                      ? "Savings Account"
                      : acc.institution)}
              </div>
              <div class="flex items-center justify-between gap-2 mt-0.5">
                <span class="text-xs text-current/70 tabular-nums truncate">
                  {typeLabel[acc.type] ?? acc.type} · {formatInr(acc.balance)}
                </span>
                {#if hasDue}
                  <Badge variant="warning">Due</Badge>
                {/if}
              </div>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    {#if activeAccount}
      <!-- Selected Account Details -->
      {#if activeAccount.type === "savings"}
        <div
          class="bg-card rounded-xl border shadow-sm overflow-hidden grid grid-cols-1 sm:grid-cols-12"
          class:opacity-60={activeAccount.status === "closed"}
        >
          <div
            class="sm:col-span-6 flex flex-col justify-between border-b sm:border-b-0 sm:border-r"
          >
            <div>
              <div class="flex items-center gap-2.5 px-5 py-3.5 border-b">
                <BankLogo institution={activeAccount.institution} />
                <div class="min-w-0">
                  <span class="font-semibold text-sm tracking-wide">
                    {activeAccount.productName || activeAccount.institution}
                  </span>
                  {#if activeAccount.productName}
                    <span class="text-xs text-muted-foreground ml-1.5">
                      {activeAccount.institution}
                    </span>
                  {/if}
                </div>
                {#if activeAccount.status === "closed"}
                  <Badge variant="secondary">Closed</Badge>
                {/if}
                {#if !activeAccount.includeInNetWorth}
                  <Badge
                    variant="outline"
                    class="border-warning/40 text-warning"
                  >
                    Excluded
                  </Badge>
                {/if}
                <div class="ml-auto flex items-center gap-1">
                  <Tooltip.Root>
                    <Tooltip.Trigger>
                      {#snippet child({ props })}<Button
                          {...props}
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onclick={() =>
                            activeAccount && openEditAccount(activeAccount)}
                        >
                          <iconify-icon icon="lucide:pencil" class="text-base"
                          ></iconify-icon>
                        </Button>{/snippet}
                    </Tooltip.Trigger><Tooltip.Content>
                      Edit account details
                    </Tooltip.Content>
                  </Tooltip.Root>

                  <Tooltip.Root>
                    <Tooltip.Trigger>
                      {#snippet child({ props })}<Button
                          {...props}
                          variant="ghost"
                          size="icon-xs"
                          class="text-destructive"
                          type="button"
                          onclick={() =>
                            activeAccount && (deleteTarget = activeAccount)}
                        >
                          <iconify-icon icon="lucide:trash-2" class="text-base"
                          ></iconify-icon>
                        </Button>{/snippet}
                    </Tooltip.Trigger><Tooltip.Content>
                      Remove this Account
                    </Tooltip.Content>
                  </Tooltip.Root>
                </div>
              </div>
              <div class="px-5 pt-5 pb-3">
                <div class="text-3xl font-bold tabular-nums">
                  <span class="text-lg align-top text-muted-foreground mr-0.5">
                    ₹
                  </span>{formatInr(activeAccount.balance, { symbol: false })}
                </div>
                {#if activeAccount.lastSyncedAt}
                  <div class="text-[11px] text-muted-foreground mt-1">
                    Updated {formatDate(activeAccount.lastSyncedAt)}
                  </div>
                {/if}
              </div>
            </div>
            <div
              class="h-16 w-full bg-gradient-to-t from-success/20 to-transparent"
            ></div>
          </div>

          <div
            class="sm:col-span-6 p-4 sm:p-5 flex flex-col justify-between gap-2.5 min-w-0"
          >
            {#each [{ name: "Account Number", value: activeAccount.accountNo }, { name: "IFSC Code", value: activeAccount.ifsc }, { name: "Swift BIC", value: activeAccount.swift }, { name: "Holder's Name", value: data.user?.name ?? "" }] as { name, value }}
              <div
                class="flex gap-2 justify-between items-center text-sm min-w-0"
              >
                <span
                  class="uppercase text-xs font-medium tracking-wider text-muted-foreground shrink-0"
                >
                  {name}
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  class="tabular-nums min-w-0 max-w-[60%]"
                  onclick={() => {
                    if (value !== null) {
                      navigator.clipboard.writeText(value.toString());
                      toast.success("Copied to clipboard");
                    }
                  }}
                >
                  <span class="truncate">{value || "—"}</span>
                  <iconify-icon
                    icon="lucide:copy"
                    class="text-muted-foreground shrink-0"
                  ></iconify-icon>
                </Button>
              </div>
            {/each}

            <Button
              variant="secondary"
              size="sm"
              class="mt-2"
              onclick={() => {
                if (!activeAccount) return;
                navigator.clipboard.writeText(
                  `Bank Name: ${activeAccount.institution}\nAccount Number: ${activeAccount.accountNo}\nIFSC Code: ${activeAccount.ifsc ?? ""}\nSwift BIC: ${activeAccount.swift ?? ""}\nHolder's Name: ${data.user?.name ?? ""}`,
                );
                toast.success("Copied all details to clipboard");
              }}
            >
              Copy all details
            </Button>
          </div>
        </div>

        {#if activeSavingsStatements.length > 0}
          <div class="bg-card rounded-xl border shadow-sm overflow-hidden">
            <div class="flex items-center justify-between px-5 py-3 border-b">
              <span class="font-semibold text-sm">Monthly Statements</span>
              <span class="text-xs text-muted-foreground">
                {activeSavingsStatements.length} statement(s)
              </span>
            </div>
            <div class="divide-y">
              {#each activeSavingsStatements as stmt}
                <div
                  class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <div class="font-medium">
                      {#if stmt.periodStart && stmt.periodEnd}
                        {formatDate(stmt.periodStart)} – {formatDate(
                          stmt.periodEnd,
                        )}
                      {:else if stmt.periodEnd}
                        Statement {formatDate(stmt.periodEnd)}
                      {:else}
                        {stmt.filename || "Bank Statement"}
                      {/if}
                    </div>
                    <div class="text-xs text-muted-foreground">
                      {stmt.filename || "Statement PDF"}
                    </div>
                  </div>
                  <div class="flex items-center gap-3 ml-auto">
                    {#if stmt.statementBalance !== null}
                      <span class="font-semibold tabular-nums">
                        {formatInr(stmt.statementBalance)}
                      </span>
                    {/if}
                    {#if stmt.storageKey || (stmt.gmailMessageId && stmt.gmailConnectionId)}
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={openingPdfId === stmt.id}
                        onclick={() => openStatementPdf(stmt.id)}
                      >
                        {#if openingPdfId === stmt.id}
                          <iconify-icon
                            icon="lucide:loader-circle"
                            class="animate-spin"
                          ></iconify-icon>
                        {:else}
                          <iconify-icon
                            icon="lucide:file-text"
                            class="size-3.5 text-sm"
                          ></iconify-icon>
                        {/if}
                        PDF
                      </Button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      {:else if activeAccount.type === "credit"}
        <div class="bg-card rounded-xl border shadow-sm overflow-hidden">
          <div class="grid grid-cols-2 sm:grid-cols-6">
            <div class="p-4 sm:p-5 border-b border-r sm:border-b-0">
              <div class="text-xs font-medium text-muted-foreground">Limit</div>
              <div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {activeAccount.creditLimit !== null
                  ? formatInr(activeAccount.creditLimit)
                  : "—"}
              </div>
              <div class="text-xs text-muted-foreground mt-1">
                Available to spend
              </div>
            </div>
            <div class="p-4 sm:p-5 border-b sm:border-b-0 sm:border-r">
              <div class="text-xs font-medium text-muted-foreground">
                Unbilled
              </div>
              <div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {formatInr(unbilled)}
              </div>
              <div class="text-xs text-muted-foreground mt-1">
                {#if activeLatestCycle?.periodEnd}
                  Since {sinceLabel(activeLatestCycle.periodEnd)}
                {:else}
                  Not yet billed
                {/if}
              </div>
            </div>
            <div class="p-4 sm:p-5 border-b border-r sm:border-b-0">
              <div class="text-xs font-medium text-muted-foreground">
                Billed
              </div>
              <div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {formatInr(billedDue)}
              </div>
              <div class="text-xs text-muted-foreground mt-1">Unpaid dues</div>
            </div>
            <div class="p-4 sm:p-5 border-b sm:border-b-0 sm:border-r">
              <div class="text-xs font-medium text-muted-foreground">
                Outstanding
              </div>
              <div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {formatInr(activeAccount.balance)}
              </div>
              <div class="text-xs text-muted-foreground mt-1">
                Billed + unbilled
              </div>
            </div>
            <div class="p-4 sm:p-5 col-span-2 sm:col-span-1 sm:border-r">
              <div class="text-xs font-medium text-muted-foreground">Left</div>
              <div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {activeAccount.creditLimit !== null
                  ? formatInr(activeAccount.creditLimit - activeAccount.balance)
                  : "—"}
              </div>
              <div class="text-xs text-muted-foreground mt-1">Balance</div>
            </div>
            <div
              class="p-4 sm:p-5 flex flex-col justify-between border-t sm:border-t-0 col-span-2 sm:col-span-1"
            >
              <div>
                <div class="text-xs font-medium text-muted-foreground truncate">
                  {activeAccount.productName || activeAccount.institution}
                </div>
                <div class="font-mono font-semibold text-lg mt-1">
                  **** {activeAccount.accountNo.slice(-4)}
                </div>
              </div>
              <div
                class="flex flex-wrap items-center justify-between gap-2 mt-3"
              >
                <div class="flex items-center gap-1">
                  <Tooltip.Root>
                    <Tooltip.Trigger>
                      {#snippet child({ props })}<Button
                          {...props}
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onclick={() =>
                            activeAccount && openEditAccount(activeAccount)}
                        >
                          <iconify-icon icon="lucide:pencil" class="text-base"
                          ></iconify-icon>
                        </Button>{/snippet}
                    </Tooltip.Trigger><Tooltip.Content>
                      Edit card details
                    </Tooltip.Content>
                  </Tooltip.Root>

                  <Tooltip.Root>
                    <Tooltip.Trigger>
                      {#snippet child({ props })}<Button
                          {...props}
                          variant="ghost"
                          size="icon-xs"
                          class="text-destructive"
                          type="button"
                          onclick={() =>
                            activeAccount && (deleteTarget = activeAccount)}
                        >
                          <iconify-icon icon="lucide:trash-2" class="text-base"
                          ></iconify-icon>
                        </Button>{/snippet}
                    </Tooltip.Trigger><Tooltip.Content>
                      Remove this Card
                    </Tooltip.Content>
                  </Tooltip.Root>
                </div>
              </div>
            </div>
          </div>
        </div>

        {#if unpaidCycle || nextStatement}
          <div class="flex flex-wrap items-center justify-between gap-3 px-1">
            {#if unpaidCycle}
              <Badge>
                <iconify-icon icon="lucide:circle-check"></iconify-icon>
                Statement arrived · {formatInr(
                  unpaidCycle.statementBalance ?? 0,
                )}
                {unpaidCycle.dueDate
                  ? ` due on ${formatDate(unpaidCycle.dueDate)}`
                  : " due"}
              </Badge>
              <div class="hidden sm:block grow h-px bg-border"></div>
              {#if unpaidCycle.periodEnd}
                <span class="text-xs text-muted-foreground">
                  Latest statement: <strong class="text-foreground">
                    {formatDate(unpaidCycle.periodEnd)}
                  </strong>
                </span>
              {/if}
            {:else if nextStatement}
              <Badge variant="outline">
                <iconify-icon icon="lucide:clock"></iconify-icon>
                {#if nextStatement.daysLeft > 0}
                  Statement arriving in {nextStatement.daysLeft} day{nextStatement.daysLeft ===
                  1
                    ? ""
                    : "s"}
                {:else}
                  Statement due any day now
                {/if}
              </Badge>
              <div class="hidden sm:block grow h-px bg-border"></div>
              <span class="text-xs text-muted-foreground">
                Next statement on
                <strong class="text-foreground">
                  ~{formatDate(nextStatement.date)}
                </strong>
              </span>
            {/if}
          </div>
        {/if}

        {#if activeCardCycles.length > 0}
          <div class="bg-card rounded-xl border shadow-sm overflow-hidden">
            <div class="flex items-center justify-between px-5 py-3 border-b">
              <span class="font-semibold text-sm">Statement Cycles</span>
              <span class="text-xs text-muted-foreground">
                {activeCardCycles.length} cycle(s)
              </span>
            </div>
            <div class="divide-y">
              {#each activeCardCycles as cycle}
                {@const linkedCount = data.accountTransactions.filter(
                  (t) => t.linkedStatementId === cycle.id,
                ).length}
                <div
                  class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <div class="font-medium">
                      {#if cycle.periodStart && cycle.periodEnd}
                        {formatDate(cycle.periodStart)} – {formatDate(
                          cycle.periodEnd,
                        )}
                      {:else if cycle.periodEnd}
                        Statement {formatDate(cycle.periodEnd)}
                      {:else}
                        {cycle.filename || "Statement Cycle"}
                      {/if}
                    </div>
                    <div class="text-xs text-muted-foreground">
                      Due {formatDate(cycle.dueDate)}
                      {#if cycle.minimumAmountDue !== null}
                        · Min {formatInr(cycle.minimumAmountDue)}
                      {/if}
                    </div>
                  </div>
                  <div class="flex items-center gap-3 ml-auto">
                    <span class="font-semibold tabular-nums">
                      {formatInr(cycle.statementBalance ?? 0)}
                    </span>
                    <Button
                      type="button"
                      variant={isPaid(cycle) ? "secondary" : "outline"}
                      size="xs"
                      class={isPaid(cycle) ? "bg-success/15 text-success" : ""}
                      onclick={() => (linkCycleId = cycle.id)}
                    >
                      {#if isPaid(cycle)}
                        Paid ✓{linkedCount > 0
                          ? ` · ${linkedCount} payment${linkedCount > 1 ? "s" : ""}`
                          : ""}
                      {:else if linkedCount > 0}
                        {formatInr(cycle.amountPaid)} paid · Add payment
                      {:else}
                        Mark Paid
                      {/if}
                    </Button>
                    {#if cycle.storageKey || (cycle.gmailMessageId && cycle.gmailConnectionId)}
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={openingPdfId === cycle.id}
                        onclick={() => openStatementPdf(cycle.id)}
                      >
                        {#if openingPdfId === cycle.id}
                          <iconify-icon
                            icon="lucide:loader-circle"
                            class="animate-spin"
                          ></iconify-icon>
                        {:else}
                          <iconify-icon
                            icon="lucide:file-text"
                            class="size-3.5 text-sm"
                          ></iconify-icon>
                        {/if}
                        PDF
                      </Button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      {:else}
        <!-- Cash on Hand detail card -->
        <div
          class="bg-card rounded-xl border p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
        >
          <div class="flex items-center gap-3.5 min-w-0">
            <BankLogo
              institution={activeAccount.institution}
              sizeClass="w-10 h-10"
            />
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="font-bold text-base truncate">
                  {activeAccount.productName || activeAccount.institution}
                </span>
                <Badge variant="secondary">
                  {activeAccount.type}
                </Badge>
                {#if !activeAccount.includeInNetWorth}
                  <Badge
                    variant="outline"
                    class="border-warning/40 text-warning"
                  >
                    Excluded
                  </Badge>
                {/if}
              </div>
              <div class="text-xs text-muted-foreground mt-0.5">
                Updates with your manual transactions
              </div>
            </div>
          </div>
          <div class="flex items-center gap-4 ml-auto">
            <div class="text-2xl font-bold tabular-nums">
              {formatInr(activeAccount.balance)}
            </div>
            <div class="flex items-center gap-1">
              <Tooltip.Root>
                <Tooltip.Trigger>
                  {#snippet child({ props })}<Button
                      {...props}
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onclick={() =>
                        activeAccount && openEditAccount(activeAccount)}
                    >
                      <iconify-icon icon="lucide:pencil" class="text-lg"
                      ></iconify-icon>
                    </Button>{/snippet}
                </Tooltip.Trigger><Tooltip.Content>
                  Edit details
                </Tooltip.Content>
              </Tooltip.Root>

              <Tooltip.Root>
                <Tooltip.Trigger>
                  {#snippet child({ props })}<Button
                      {...props}
                      variant="ghost"
                      size="icon-sm"
                      class="text-destructive"
                      type="button"
                      onclick={() =>
                        activeAccount && (deleteTarget = activeAccount)}
                    >
                      <iconify-icon icon="lucide:trash-2" class="text-lg"
                      ></iconify-icon>
                    </Button>{/snippet}
                </Tooltip.Trigger><Tooltip.Content>Delete</Tooltip.Content>
              </Tooltip.Root>
            </div>
          </div>
        </div>
      {/if}

      <!-- Recent Transactions for the selected account (latest 5; View all links to the full list) -->
      <div class="@container">
        <div
          class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
        >
          <h3 class="font-semibold text-sm text-muted-foreground">
            Recent Transactions
          </h3>
          <div class="flex items-center gap-3 text-xs tabular-nums">
            <Button
              variant="link"
              size="xs"
              href="/transactions?accountId={activeAccount.id}"
            >
              View all →
            </Button>
          </div>
        </div>

        {#if activeAccountTxns.length === 0}
          <p
            class="p-5 text-sm text-muted-foreground bg-card rounded-xl border shadow-sm"
          >
            No transactions recorded for this account yet.
          </p>
        {:else}
          <div>
            {#each recentTxns as t (t.id)}
              <TransactionItem
                tx={t}
                href="/transactions?tx={t.id}"
                account={activeAccount}
              />
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<Modal.Root
  open={linkCycle !== null}
  onOpenChange={(o) => !o && (linkCycleId = null)}
>
  <Modal.Content class="sm:max-w-md">
    {#if linkCycle}
      {@const hasLinked = linkCandidates.some(
        (t) => t.linkedStatementId === linkCycle.id,
      )}
      <Modal.Header>
        <Modal.Title>
          {isPaid(linkCycle) ? "Payments" : "Mark as paid"}
        </Modal.Title>
        <Modal.Description>
          Due {formatInr(linkCycle.statementBalance ?? 0)} · Paid {formatInr(
            linkCycle.amountPaid,
          )}
        </Modal.Description>
      </Modal.Header>
      <div class="flex min-w-0 flex-col gap-2">
        <p
          class="text-xs font-medium uppercase tracking-wide text-muted-foreground"
        >
          Link the bank payment
        </p>
        <div class="max-h-72 overflow-y-auto rounded-xl border divide-y">
          {#each linkCandidates as t (t.id)}
            {@const linked = t.linkedStatementId === linkCycle.id}
            {@const acct = data.accounts.find((a) => a.id === t.accountId)}
            <form
              action="?/linkStatementPayment"
              method="post"
              use:enhance
              class="flex items-center justify-between gap-3 px-3 py-2.5 text-sm {linked
                ? 'bg-success/10'
                : ''}"
            >
              <input type="hidden" name="cycleId" value={linkCycle.id} />
              <input type="hidden" name="transactionId" value={t.id} />
              <input
                type="hidden"
                name="link"
                value={linked ? "false" : "true"}
              />
              <div class="min-w-0">
                <div class="truncate font-medium">
                  {t.merchant || t.notes || "Transaction"}
                </div>
                <div class="truncate text-xs text-muted-foreground">
                  {formatDate(t.createdAt)} · {acct?.productName ||
                    acct?.institution}
                </div>
                {#if t.merchant && t.notes && t.notes !== t.merchant}
                  <div class="truncate text-xs text-muted-foreground">
                    {t.notes}
                  </div>
                {/if}
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span class="font-semibold tabular-nums">
                  {formatInr(t.amount)}
                </span>
                <Button
                  type="submit"
                  size="xs"
                  variant={linked ? "secondary" : "outline"}
                >
                  {linked ? "Unlink" : "Link"}
                </Button>
              </div>
            </form>
          {:else}
            <p class="px-3 py-6 text-center text-sm text-muted-foreground">
              No transactions tagged Credit Bill.
            </p>
          {/each}
        </div>
      </div>
      {#if !isPaid(linkCycle) || !hasLinked}
        <form
          action="?/toggleCyclePaid"
          method="post"
          class="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t pt-4"
          use:enhance={() =>
            async ({ update }) => {
              await update();
              linkCycleId = null;
            }}
        >
          <input type="hidden" name="cycleId" value={linkCycle.id} />
          <input
            type="hidden"
            name="paid"
            value={isPaid(linkCycle) ? "false" : "true"}
          />
          <span class="text-xs text-muted-foreground">
            {isPaid(linkCycle)
              ? "Marked paid manually."
              : "Paid some other way?"}
          </span>
          <Button type="submit" variant="outline" size="sm">
            {isPaid(linkCycle)
              ? "Mark as unpaid"
              : "Mark as paid without a transaction"}
          </Button>
        </form>
      {/if}
    {/if}
  </Modal.Content>
</Modal.Root>

<!-- Add Cash Modal -->
<Modal.Root bind:open={cashModalOpen}>
  <Modal.Content class="sm:max-w-sm">
    <Modal.Header>
      <Modal.Title>Add Cash</Modal.Title>
    </Modal.Header>
    <form
      class="flex flex-col gap-3"
      action="?/addCash"
      method="post"
      use:enhance={() => {
        return async ({ update }) => {
          await update();
          cashModalOpen = false;
        };
      }}
    >
      <div class="flex flex-col gap-1">
        <Label for="cash-name">Name</Label>
        <Input
          id="cash-name"
          type="text"
          name="name"
          placeholder="e.g. Cash on Hand"
          required
        />
      </div>
      <div class="flex flex-col gap-1">
        <Label for="cash-balance">Opening Balance (₹)</Label>
        <Input
          id="cash-balance"
          type="number"
          step="0.01"
          name="balance"
          value="0"
          required
        />
      </div>
      <Button class="mt-1" type="submit">Save</Button>
    </form>
  </Modal.Content>
</Modal.Root>

<!-- Edit Account Metadata Modal -->
<Modal.Root bind:open={editAccountModalOpen}>
  <Modal.Content class="sm:max-w-sm">
    {#if editingAccount}
      <Modal.Header>
        <Modal.Title>Edit {editingAccount.institution}</Modal.Title>
      </Modal.Header>
      <form
        id="account-edit-form"
        class="flex flex-col gap-3"
        action="?/updateAccountMeta"
        method="post"
        onchange={(e) => {
          if (e.currentTarget.dataset.skipAutoSave) return;
          e.currentTarget.requestSubmit();
        }}
        use:enhance={() => {
          return async ({ update }) => {
            await update({ reset: false });
          };
        }}
      >
        <input type="hidden" name="id" value={editingAccount.id} />

        <div class="flex flex-col gap-1">
          <Label for="edit-name">Name</Label>
          <Input
            id="edit-name"
            type="text"
            name="productName"
            value={editingAccount.productName ?? ""}
            placeholder={editingAccount.type === "credit"
              ? "e.g. Millennia, Swiggy, Tata Neu Plus"
              : editingAccount.institution}
          />
        </div>

        {#if editingAccount.type === "savings"}
          <div class="flex flex-col gap-1">
            <Label for="edit-swift">Swift BIC</Label>
            <Input
              id="edit-swift"
              type="text"
              name="swift"
              value={editingAccount.swift ?? ""}
              placeholder="Optional"
            />
          </div>
        {/if}

        {#if editingAccount.type === "savings" || editingAccount.type === "credit"}
          <div class="flex flex-col gap-1">
            <div class="flex items-center justify-between">
              <Label for="edit-pdf-pw">Statement PDF Password</Label>
              {#if editingAccount.hasPdfPassword}
                <Label class="text-muted-foreground">
                  <Checkbox
                    name="clearPdfPassword"
                    value="true"
                    bind:checked={clearPdfPassword}
                  /> Clear saved
                </Label>
              {/if}
            </div>
            <Input
              id="edit-pdf-pw"
              type="password"
              name="pdfPassword"
              disabled={clearPdfPassword}
              placeholder={editingAccount.hasPdfPassword
                ? "Saved (enter new to replace)"
                : "Optional"}
            />
          </div>
        {/if}

        <Label class="justify-between py-1">
          <span class="text-sm">Include in Net Worth & Cash</span>
          <Switch
            size="sm"
            bind:checked={editingAccount.includeInNetWorth}
            onCheckedChange={(checked) => {
              const f = document.getElementById(
                "account-edit-form",
              ) as HTMLFormElement | null;
              const hidden = f?.querySelector<HTMLInputElement>(
                'input[name="includeInNetWorth"]',
              );
              if (hidden) hidden.value = String(checked);
              f?.requestSubmit();
            }}
          />
          <input
            type="hidden"
            name="includeInNetWorth"
            value={String(editingAccount.includeInNetWorth)}
          />
        </Label>

        <Label class="justify-between py-1">
          <span class="text-sm">Mark Account Closed</span>
          <Switch
            size="sm"
            checked={editingAccount.status === "closed"}
            onCheckedChange={(checked) => {
              if (!editingAccount) return;
              const nextStatus = checked ? "closed" : "active";
              editingAccount.status = nextStatus;
              const f = document.getElementById(
                "account-edit-form",
              ) as HTMLFormElement | null;
              const hidden = f?.querySelector<HTMLInputElement>(
                'input[name="status"]',
              );
              if (hidden) hidden.value = nextStatus;
              f?.requestSubmit();
            }}
          />
          <input type="hidden" name="status" value={editingAccount.status} />
        </Label>

        <div class="flex justify-between gap-2 mt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="text-destructive"
            onclick={() => {
              if (!editingAccount) return;
              deleteTarget = editingAccount;
              editAccountModalOpen = false;
            }}
          >
            Delete
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => (editAccountModalOpen = false)}
          >
            Done
          </Button>
        </div>
      </form>
    {/if}
  </Modal.Content>
</Modal.Root>

<!-- Confirm Disconnect Gmail Modal -->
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
        class="flex justify-end gap-2"
        use:enhance={() => {
          disconnectTarget = null;
        }}
      >
        <input type="hidden" name="connectionId" value={disconnectTarget.id} />
        <Button
          type="button"
          variant="outline"
          onclick={() => (disconnectTarget = null)}
        >
          Cancel
        </Button>
        <Button type="submit" variant="destructive">Disconnect</Button>
      </form>
    {/if}
  </Modal.Content>
</Modal.Root>

<!-- Confirm Delete Modal -->
<Modal.Root
  open={!!deleteTarget}
  onOpenChange={(open) => {
    if (!open) deleteTarget = null;
  }}
>
  <Modal.Content class="sm:max-w-sm">
    {#if deleteTarget}
      {@const isCard = deleteTarget.type === "credit"}
      {@const kind = isCard
        ? "credit card"
        : deleteTarget.type === "cash"
          ? "cash account"
          : "savings account"}
      <Modal.Header>
        <Modal.Title>Delete {kind}?</Modal.Title>
        <Modal.Description>
          <span class="font-medium text-foreground">
            {deleteTarget.type === "cash"
              ? deleteTarget.productName || "Cash"
              : `${deleteTarget.institution}${deleteTarget.productName ? ` ${deleteTarget.productName}` : ""} **${deleteTarget.accountNo.slice(-4)}`}
          </span>
          and all its transactions{deleteTarget.type === "cash"
            ? ""
            : " and statements"} will be permanently removed. This can't be undone.
        </Modal.Description>
      </Modal.Header>
      <form
        action="?/delete"
        method="post"
        class="flex justify-end gap-2"
        use:enhance={(input) => {
          deleteTarget = null;
          return deleteAccount(input);
        }}
      >
        <input type="hidden" name="id" value={deleteTarget.id} />
        <Button
          type="button"
          variant="outline"
          onclick={() => (deleteTarget = null)}
        >
          Cancel
        </Button>
        <Button type="submit" variant="destructive">Delete</Button>
      </form>
    {/if}
  </Modal.Content>
</Modal.Root>

<!-- Upload Statement PDF Modal -->
<Modal.Root bind:open={uploadPdfModalOpen}>
  <Modal.Content class="sm:max-w-md">
    <Modal.Header>
      <Modal.Title>Upload Statement PDF</Modal.Title>
      <Modal.Description>
        Your saved <a href="/profile" class="underline hover:text-foreground">
          Profile
        </a> details (DOB & mobile) are used automatically if needed.
      </Modal.Description>
    </Modal.Header>
    <form
      class="flex flex-col gap-3"
      action="?/uploadPdf"
      method="post"
      enctype="multipart/form-data"
      use:enhance
    >
      <div class="flex flex-col gap-1">
        <Label for="upload-pdf-file">Statement PDF</Label>
        <Input
          id="upload-pdf-file"
          type="file"
          name="pdf"
          accept="application/pdf,.pdf"
          required
        />
      </div>

      <div class="flex flex-col gap-1">
        <Label for="upload-pw">PDF Password (optional)</Label>
        <Input
          id="upload-pw"
          type="password"
          name="customPassword"
          bind:value={customPassword}
          placeholder="Only if different from your profile details"
        />
      </div>

      <Button class="mt-1" type="submit">Parse Statement</Button>
    </form>
  </Modal.Content>
</Modal.Root>

<form
  class="hidden"
  bind:this={autoDiscoverForm}
  action="?/discoverAccounts"
  method="post"
  use:enhance={() => {
    discovering = true;
    return async ({ update }) => {
      await update();
      discovering = false;
    };
  }}
>
  <input type="hidden" name="dob" value={dob} />
  <input type="hidden" name="phone" value={phone} />
</form>

<!-- Guided Add / Discover Account Drawer & Modal (Fold-inspired) -->
<Modal.Root
  bind:open={addAccountOpen}
  onOpenChange={(open) => {
    if (!open && addStep === "loading") discovering = false;
  }}
>
  <Modal.Content class="sm:max-w-lg grid-cols-[minmax(0,1fr)]">
    {#if addStep === "provider"}
      <Modal.Header class="pe-8 text-center sm:text-left">
        <p
          class="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground"
        >
          Before we proceed
        </p>
        <Modal.Title class="text-lg">
          Who's your bank or card provider?
        </Modal.Title>
      </Modal.Header>

      <RadioGroup.Root
        bind:value={selectedProviderId}
        class="max-h-72 overflow-y-auto pr-0.5"
      >
        {#each PROVIDERS as provider}
          {@const checked = selectedProviderId === provider.id}
          <Label
            for="provider-{provider.id}"
            class="w-full rounded-xl border px-3.5 py-2.5 font-normal {checked
              ? 'border-primary bg-primary/5'
              : 'bg-card hover:bg-muted/50'}"
          >
            <RadioGroup.Item id="provider-{provider.id}" value={provider.id} />
            {#if provider.id === "ALL"}
              <span
                class="w-6 h-6 rounded bg-muted grid place-items-center shrink-0"
              >
                <iconify-icon
                  icon="lucide:sparkles"
                  class="text-sm text-muted-foreground"
                ></iconify-icon>
              </span>
            {:else}
              <BankLogo institution={provider.id} sizeClass="w-6 h-6" />
            {/if}
            <span class="text-sm font-medium truncate">{provider.label}</span>
            <span class="ml-auto flex gap-1 shrink-0">
              {#each provider.supports as kind}
                <Badge variant="outline">
                  {kind === "credit"
                    ? "Credit Card"
                    : "Savings"}{provider.beta.includes(kind) ? " · Beta" : ""}
                </Badge>
              {/each}
            </span>
          </Label>
        {/each}
      </RadioGroup.Root>

      <div
        class="flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-3.5 py-2.5"
      >
        <p class="text-xs text-muted-foreground">
          Don't see your bank? Forward us a statement and one transaction alert,
          and we'll add support for it.
        </p>
        <Button
          href="mailto:{SUPPORT_EMAIL}?subject={encodeURIComponent(
            'Bank support request',
          )}&body={encodeURIComponent(
            'Bank and account type (savings / credit card):\n\nPlease attach the statement PDF and forward one transaction alert email.',
          )}"
          target="_blank"
          rel="noopener noreferrer"
          variant="secondary"
          size="xs"
          class="shrink-0"
        >
          Request support
        </Button>
      </div>

      <div class="flex flex-col gap-2 pt-1">
        <Button class="w-full" onclick={() => (addStep = "email")}>
          Continue
        </Button>
        <div class="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => {
              addAccountOpen = false;
              uploadPdfModalOpen = true;
            }}
          >
            <iconify-icon icon="lucide:file-up"></iconify-icon>
            Upload PDF
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => {
              addAccountOpen = false;
              cashModalOpen = true;
            }}
          >
            <iconify-icon icon="lucide:banknote"></iconify-icon>
            Cash on Hand
          </Button>
        </div>
      </div>
    {:else if addStep === "email"}
      <div class="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Back to provider selection"
          onclick={() => (addStep = "provider")}
        >
          <iconify-icon icon="lucide:arrow-left" class="text-lg"></iconify-icon>
        </Button>
        {#if selectedProvider.id === "ALL"}
          <span class="w-7 h-7 rounded-lg bg-muted grid place-items-center">
            <iconify-icon icon="lucide:sparkles" class="text-base"
            ></iconify-icon>
          </span>
        {:else}
          <BankLogo institution={selectedProvider.id} sizeClass="w-7 h-7" />
        {/if}
        <span class="text-sm font-semibold">{selectedProvider.label}</span>
      </div>

      <Modal.Title class="text-base font-medium leading-snug">
        We'll use the following email to look for your
        {selectedProvider.id === "ALL"
          ? "bank & credit card"
          : selectedProvider.label}
        transaction and statement emails.
      </Modal.Title>

      {#if data.gmailConnections.length > 0}
        <div class="bg-muted/60 rounded-xl p-3 flex flex-col gap-2.5">
          <RadioGroup.Root
            value={String(selectedConnection?.id)}
            onValueChange={(v) => (selectedConnectionId = Number(v))}
          >
            {#each data.gmailConnections as conn}
              {@const isChosen = selectedConnection?.id === conn.id}
              <Label
                for="connection-{conn.id}"
                class="w-full justify-between bg-card border rounded-xl px-3.5 py-3 font-normal {isChosen
                  ? 'border-primary'
                  : 'hover:bg-muted/40'}"
              >
                <div class="min-w-0">
                  <div class="font-semibold text-sm truncate">{conn.email}</div>
                  <Badge
                    variant="secondary"
                    class="mt-1 text-[10px] uppercase tracking-wider {conn.status ===
                    'active'
                      ? 'bg-success/15 text-success'
                      : 'bg-destructive/15 text-destructive'}"
                  >
                    {conn.status === "active" ? "Signed in" : conn.status}
                  </Badge>
                </div>
                <RadioGroup.Item
                  id="connection-{conn.id}"
                  value={String(conn.id)}
                />
              </Label>
            {/each}
          </RadioGroup.Root>

          <div class="flex justify-center">
            <Button href="/api/gmail/connect" variant="secondary" size="xs">
              Choose another email
            </Button>
          </div>
        </div>

        <div class="text-xs text-muted-foreground space-y-1 pt-1">
          <div
            class="flex items-center gap-1.5 font-semibold text-foreground uppercase tracking-wide text-[11px]"
          >
            <iconify-icon icon="lucide:info" class="text-sm"></iconify-icon>
            Important
          </div>
          <p>
            Ensure that your inbox contains at least one email
            {selectedProvider.id === "ALL"
              ? ""
              : `from ${selectedProvider.label} `}with a PDF statement for the
            account you're trying to add.
          </p>
        </div>

        <form
          action="?/discoverAccounts"
          method="post"
          use:enhance={() => {
            discovering = true;
            addStep = "loading";
            return async ({ update }) => {
              await update();
              discovering = false;
            };
          }}
        >
          <input
            type="hidden"
            name="connectionId"
            value={selectedConnection?.id ?? ""}
          />
          <input type="hidden" name="query" value={selectedProvider.query} />
          <input type="hidden" name="dob" value={dob} />
          <input type="hidden" name="phone" value={phone} />
          <Button type="submit" class="w-full">Discover with this email</Button>
        </form>
      {:else}
        <div
          class="bg-muted/60 rounded-xl p-5 text-center flex flex-col items-center gap-3"
        >
          <iconify-icon icon="mdi:gmail" class="text-3xl text-muted-foreground"
          ></iconify-icon>
          <div class="text-sm text-muted-foreground">
            Connect your Gmail account to scan statement PDFs automatically.
          </div>
          <Button href="/api/gmail/connect" class="w-full">
            <iconify-icon icon="mdi:gmail" class="text-lg"></iconify-icon>
            Connect Gmail
          </Button>
        </div>
      {/if}
    {:else if addStep === "loading" || discovering}
      <div class="py-12 flex flex-col items-center text-center gap-3">
        <div
          class="w-14 h-14 rounded-xl bg-primary/10 text-primary grid place-items-center"
        >
          <iconify-icon
            icon="lucide:loader-circle"
            class="text-3xl animate-spin"
          ></iconify-icon>
        </div>
        <div>
          <Modal.Title class="text-lg font-bold tracking-tight">
            Discovering your accounts..
          </Modal.Title>
          <p class="text-xs text-muted-foreground mt-1">
            Scanning {selectedConnection?.email ?? "Gmail"} for statement PDFs. This
            may take a while.
          </p>
        </div>
      </div>
    {:else if discovery}
      {@const isManualUpload = discovery.connectionId === 0}
      {@const actionableAccounts = isManualUpload
        ? discovery.accounts
        : discovery.accounts.filter((a) => !a.alreadyAdded)}
      {@const existingFound = isManualUpload
        ? []
        : discovery.accounts.filter((a) => a.alreadyAdded)}
      <div class="flex flex-col items-center text-center gap-1.5 pt-1">
        <div class="w-10 h-10 rounded-xl bg-muted grid place-items-center mb-1">
          <iconify-icon icon="lucide:landmark" class="text-xl"></iconify-icon>
        </div>
        <Modal.Title class="text-lg font-bold tracking-tight">
          {#if isManualUpload && actionableAccounts.length > 0}
            Statement parsed
          {:else if actionableAccounts.length > 0}
            Discovered {actionableAccounts.length} new account{actionableAccounts.length ===
            1
              ? ""
              : "s"}!
          {:else if existingFound.length > 0}
            Discovered accounts
          {:else}
            No new accounts found
          {/if}
        </Modal.Title>
        <p class="text-xs text-muted-foreground max-w-sm">
          {#if actionableAccounts.length > 0}
            Verify the details below before adding to your workspace.
          {:else}
            Scanned {discovery.emailCount} statement email(s) in {discovery.connectionEmail}.
          {/if}
        </p>
      </div>

      {#if existingFound.length > 0}
        <div class="flex flex-wrap justify-center gap-2">
          {#each existingFound as acc}
            <span
              class="inline-flex items-center gap-1.5 rounded-full bg-success/15 border border-success/35 text-success px-3 py-1.5 text-xs font-semibold"
            >
              <iconify-icon
                icon="lucide:circle-check"
                class="text-base text-success"
              ></iconify-icon>
              <BankLogo institution={acc.institution} sizeClass="w-4 h-4" />
              <span class="font-mono">**{acc.accountNo.slice(-4)}</span>
            </span>
          {/each}
        </div>
      {/if}

      {#if discovery.needsDobOrPassword || discovery.lockedSubjects.length > 0}
        <form
          class="bg-muted p-3 rounded-xl flex flex-wrap gap-3 items-end w-full min-w-0 text-left"
          action="?/discoverAccounts"
          method="post"
          use:enhance={() => {
            discovering = true;
            addStep = "loading";
            return async ({ update }) => {
              await update();
              discovering = false;
            };
          }}
        >
          <p class="w-full text-[11px] text-muted-foreground">
            Tip: Adding your DOB and phone number on your
            <a href="/profile" class="underline hover:text-foreground">
              Profile page
            </a>
            helps auto-unlock password-protected statements for most supported banks.
          </p>
          {#if discovery.lockedSubjects.length > 0}
            <div
              class="w-full text-xs text-warning bg-warning/15 px-2.5 py-1.5 rounded-lg flex flex-col gap-1"
            >
              <strong>
                {discovery.lockedItems.length}
                {discovery.lockedItems.length === 1
                  ? "statement is"
                  : "statements are"} locked — enter each password you know
              </strong>
              {#if discovery.lockedHints?.length}
                {#each discovery.lockedHints as hint}
                  <div class="text-[11px] text-muted-foreground">
                    Hint: {hint}
                  </div>
                {/each}
              {/if}
            </div>
          {/if}
          <input
            type="hidden"
            name="connectionId"
            value={discovery.connectionId}
          />
          <input type="hidden" name="query" value={discovery.query} />
          <input
            type="hidden"
            name="passwords"
            value={JSON.stringify(emailPasswords)}
          />
          <div class="flex flex-col gap-2 w-full max-h-72 overflow-y-auto pr-1">
            {#each discovery.lockedItems as item (item.id)}
              <div
                class="flex flex-wrap items-center gap-x-3 gap-y-2 bg-background rounded-lg px-3 py-2.5"
              >
                <BankLogo
                  institution={item.institution ?? ""}
                  sizeClass="w-6 h-6"
                />
                <Label
                  for="disc-pw-{item.id}"
                  class="flex flex-col items-start gap-0 grow basis-0 min-w-0 text-left"
                >
                  <span>{item.institution ?? "Statement"}</span>
                  <span
                    class="block w-full truncate text-[11px] font-normal text-muted-foreground"
                  >
                    {item.subject}
                  </span>
                </Label>
                <Input
                  id="disc-pw-{item.id}"
                  type="password"
                  class="w-full sm:w-40 sm:shrink-0"
                  bind:value={emailPasswords[item.id]}
                  placeholder="Password"
                />
              </div>
            {/each}
          </div>
          <Button size="sm" class="ml-auto" type="submit">Unlock & Scan</Button>
        </form>
      {/if}

      {#if actionableAccounts.length > 0}
        <div class="flex flex-col gap-2.5 max-h-72 overflow-y-auto">
          {#each actionableAccounts as acc}
            {@const accKey = `${acc.type}:${acc.institution}:${acc.accountNo}`}
            <div
              class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border rounded-xl p-3.5"
            >
              <div class="grow min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
                  <span class="font-semibold text-sm">{acc.institution}</span>
                  {#if acc.productName}
                    <Badge variant="secondary">{acc.productName}</Badge>
                  {/if}
                  <Badge variant="outline">
                    {acc.type === "credit" ? "Credit Card" : "Savings"}
                  </Badge>
                  <span class="font-mono text-xs">
                    **{acc.accountNo.slice(-4)}
                  </span>
                  {#if acc.alreadyAdded}
                    <Badge variant="secondary" class="bg-info/15 text-info">
                      Existing account
                    </Badge>
                  {/if}
                </div>
                <div class="text-xs text-muted-foreground mt-1">
                  {acc.label}
                </div>
                <div class="flex flex-wrap gap-3 text-xs mt-2 tabular-nums">
                  <span>
                    {acc.type === "credit" ? "Due" : "Balance"}:
                    <strong>{formatInr(acc.balance)}</strong>
                  </span>
                  {#if acc.dueDate}
                    <span>
                      Due Date: <strong>{formatDate(acc.dueDate)}</strong>
                    </span>
                  {/if}
                  <span>Txns: <strong>{acc.transactions.length}</strong></span>
                  {#if acc.extraStatements?.length}
                    <span>+{acc.extraStatements.length} older</span>
                  {/if}
                </div>
              </div>
              <form
                action="?/confirmAccounts"
                method="post"
                use:enhance={() => {
                  confirmingKeys = [...confirmingKeys, accKey];
                  return async ({ update }) => {
                    try {
                      await update();
                    } finally {
                      confirmingKeys = confirmingKeys.filter(
                        (key) => key !== accKey,
                      );
                    }
                  };
                }}
              >
                <input
                  type="hidden"
                  name="customPassword"
                  value={emailPasswords[acc.gmailMessageId ?? ""]?.trim() ||
                    customPassword}
                />
                <input
                  type="hidden"
                  name="accounts"
                  value={JSON.stringify([acc])}
                />
                <Button
                  size="sm"
                  class="w-full sm:w-auto"
                  type="submit"
                  disabled={confirmingKeys.includes(accKey)}
                >
                  {#if confirmingKeys.includes(accKey)}
                    <iconify-icon
                      icon="lucide:loader-circle"
                      class="animate-spin"
                    ></iconify-icon>
                    {acc.alreadyAdded ? "Importing..." : "Adding..."}
                  {:else}
                    {acc.alreadyAdded ? "Import Statement" : "Add Account"}
                  {/if}
                </Button>
              </form>
            </div>
          {/each}
        </div>
      {:else if !discovery.needsDobOrPassword}
        <p class="text-center text-xs text-muted-foreground">
          {lastConfirmedKey
            ? "All discovered accounts have been added."
            : existingFound.length > 0
              ? "No new accounts to add."
              : "No supported bank/card statements matched this scan."}
        </p>
      {/if}

      {#if discovery.errors?.length}
        <div class="text-xs text-destructive bg-destructive/10 p-2 rounded-xl">
          {#each discovery.errors as err}
            <div>{err}</div>
          {/each}
        </div>
      {/if}

      <Button
        variant={actionableAccounts.length > 0 ? "outline" : "default"}
        class="w-full"
        onclick={() => (addAccountOpen = false)}
      >
        {actionableAccounts.length > 0 ? "Done" : "Exit"}
      </Button>
    {/if}
  </Modal.Content>
</Modal.Root>

<Modal.Root
  open={Boolean(data.pendingGmail)}
  onOpenChange={(open) => {
    if (!open) cancelMoveForm?.requestSubmit();
  }}
>
  <Modal.Content class="sm:max-w-md">
    <Modal.Header>
      <Modal.Title>Move this Gmail here?</Modal.Title>
      <Modal.Description>
        {data.pendingGmail} is connected to another Prosper Mint account. Moving it
        disconnects it there, and that account stops syncing.
      </Modal.Description>
    </Modal.Header>
    <div class="flex justify-end gap-2">
      <form
        bind:this={cancelMoveForm}
        action="?/cancelMoveGmail"
        method="post"
        use:enhance
      >
        <Button type="submit" variant="outline">Cancel</Button>
      </form>
      <form action="?/moveGmail" method="post">
        <Button type="submit">Move Gmail</Button>
      </form>
    </div>
  </Modal.Content>
</Modal.Root>
