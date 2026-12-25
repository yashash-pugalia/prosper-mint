<script lang="ts">
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { deserialize, enhance } from "$app/forms";
  import { afterNavigate, goto, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import { toast } from "svelte-sonner";
  import { queryParameters, ssp } from "sveltekit-search-params";
  import BankLogo from "#lib/components/BankLogo.svelte";
  import TransactionItem from "#lib/components/TransactionItem.svelte";
  import * as Modal from "#lib/components/modal/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import * as NativeSelect from "#lib/components/ui/native-select/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { formatDate, formatIst } from "#lib/dates.ts";
  import { formatInr } from "#lib/index.ts";
  import { merchants, tags } from "../store";

  let { form, data } = $props();

  let selectedTrIds = $state<number[]>([]);
  let showDetailsId = $state(0);
  let bulkSheetOpen = $state(false);
  let deleteConfirm = $state<{ ids: number[] } | null>(null);
  const detailsTx = $derived(
    data.transactions.find((t) => t.id === showDetailsId),
  );
  // Keep the last transaction rendered so the sheet's close animation has content.
  let lastDetailsTx = $state<(typeof data.transactions)[number]>();
  $effect(() => {
    if (detailsTx) lastDetailsTx = detailsTx;
  });
  $effect(() => {
    if (!selectedTrIds.length) bulkSheetOpen = false;
  });
  let search = $state("");
  let excludedOnly = $state(false);

  let addModalOpen = $state(false);
  // Per panel: the hidden desktop or mobile copy would otherwise close the other's hint.
  let tagHintPanel = $state("");
  let filtersOpen = $state(false);
  let bulkView = $state<"menu" | "tag" | "merchant">("menu");
  let bulkTagQuery = $state("");
  let bulkMerchantInput = $state("");
  let bulkBusy = $state(false);

  // showDefaults:false stops the library rewriting the URL with every default on mount, which caused a second load.
  const params = queryParameters(
    {
      filterTransactionType: ssp.string("all"),
      sortBy: ssp.string("desc"),
      timeRange: ssp.string("all"),
      accountId: ssp.string(""),
      tag: ssp.string(""),
      untagged: ssp.string(""),
      noMerchant: ssp.string(""),
    },
    { showDefaults: false },
  );

  let addModalKind = $state<"expense" | "income">("expense");

  function openDetails(t: (typeof data.transactions)[number]) {
    showDetailsId = showDetailsId === t.id ? 0 : t.id;
  }

  function toggleSelectedTxn(id: number) {
    selectedTrIds = selectedTrIds.includes(id)
      ? selectedTrIds.filter((i) => i !== id)
      : [...selectedTrIds, id];
    if (!selectedTrIds.length) bulkView = "menu";
  }

  async function runBulkAction(actionType: string, value = "") {
    if (!selectedTrIds.length || bulkBusy) return;
    bulkBusy = true;
    try {
      const body = new FormData();
      body.set("ids", JSON.stringify(selectedTrIds));
      body.set("actionType", actionType);
      body.set("value", value);
      const res = await fetch("?/bulkUpdate", { method: "POST", body });
      const result = deserialize(await res.text());
      if (result.type === "success") {
        toast(
          String(
            (result.data as { message?: string })?.message ??
              "Updated transactions.",
          ),
        );
        await invalidateAll();
        bulkView = "menu";
      } else if (result.type === "failure") {
        toast(
          String(
            (result.data as { message?: string })?.message ?? "Update failed.",
          ),
        );
      }
    } finally {
      bulkBusy = false;
    }
  }

  const activeFilterCount = $derived(
    [
      excludedOnly,
      params.filterTransactionType !== "all",
      params.sortBy !== "desc",
      params.timeRange !== "all",
      Boolean(params.accountId),
      Boolean(params.tag),
      params.untagged === "1",
      params.noMerchant === "1",
    ].filter(Boolean).length,
  );

  const hasActiveFilters = $derived(
    Boolean(search.trim()) || activeFilterCount > 0,
  );

  function resetFilters() {
    search = "";
    excludedOnly = false;
    params.filterTransactionType = "all";
    params.sortBy = "desc";
    params.timeRange = "all";
    params.accountId = "";
    params.tag = "";
    params.untagged = "";
    params.noMerchant = "";
  }

  const visibleTransactions = $derived(
    data.transactions.filter((t) => {
      if (excludedOnly && !t.excludeFromCashflow) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const acc = data.accounts.find((a) => a.id === t.accountId);
      const amountQ = q.replace(/[₹,\s]/g, "");
      return (
        (amountQ !== "" && Math.abs(t.amount).toString().includes(amountQ)) ||
        t.merchant?.toLowerCase().includes(q) ||
        t.tag?.toLowerCase().includes(q) ||
        t.notes?.toLowerCase().includes(q) ||
        `${acc?.institution ?? ""} ${acc?.productName ?? ""}`
          .toLowerCase()
          .includes(q)
      );
    }),
  );

  const groupedMonths = $derived.by(() => {
    if (params.sortBy === "amount_desc" || params.sortBy === "amount_asc") {
      return [
        { label: "All Matching Transactions", items: visibleTransactions },
      ];
    }
    const groups = new Map<string, typeof visibleTransactions>();
    for (const t of visibleTransactions) {
      const label = formatIst(t.createdAt, { month: "long", year: "numeric" });
      const arr = groups.get(label) ?? [];
      arr.push(t);
      groups.set(label, arr);
    }
    return [...groups.entries()].map(([label, items]) => ({ label, items }));
  });

  function exportCsv() {
    const header = ["Date", "Amount", "Merchant", "Tag", "Account", "Notes"];
    const rows = visibleTransactions.map((t) => {
      const acc = data.accounts.find((a) => a.id === t.accountId);
      return [
        t.createdAt.toISOString(),
        t.amount,
        t.merchant ?? "",
        t.tag ?? "",
        acc ? `${acc.institution} **${acc.accountNo.slice(-4)}` : "",
        t.notes ?? "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    });
    const blob = new Blob([[header.join(","), ...rows].join("\n")], {
      type: "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prosper-mint-transactions.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  $effect(() => {
    if (form?.message) toast(form.message);
  });

  // Runs after SvelteKit's own scroll-to-top, so it also works when arriving from another page.
  afterNavigate(() => {
    const id = page.url.searchParams.get("tx");
    // Mobile cards and the desktop table both render; scroll the visible one.
    [...document.querySelectorAll(`[data-tx="${id}"]`)]
      .find((el) => (el as HTMLElement).offsetParent)
      ?.scrollIntoView({ block: "center" });
  });

  onMount(() => {
    if (!data.accounts.length) {
      toast("Please add an account first");
      goto("/accounts");
      return;
    }
    const initialQ = page.url.searchParams.get("q");
    if (initialQ) search = initialQ;
    const initialTx = Number(page.url.searchParams.get("tx"));
    if (initialTx) {
      const match = data.transactions.find((t) => t.id === initialTx);
      if (match) openDetails(match);
    }
  });
</script>

<div class="flex flex-col gap-3 sm:gap-4 py-1 sm:py-2">
  <!-- Action bar -->
  <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
    <Button size="sm" class="shrink-0" onclick={() => (addModalOpen = true)}>
      <iconify-icon icon="lucide:plus" class="text-base"></iconify-icon>
      Add
    </Button>
    <Button
      variant="outline"
      size="sm"
      class="bg-card shrink-0 ml-auto"
      aria-label="Export CSV"
      onclick={exportCsv}
    >
      <iconify-icon icon="lucide:download" class="text-base"></iconify-icon>
      <span class="hidden sm:inline">Export</span>
    </Button>
  </div>

  <div class="flex flex-col sm:flex-row gap-4 w-full items-start">
    <div class="flex flex-col w-full min-w-0 gap-3">
      <!-- Search + filter modal trigger -->
      <div
        class="bg-card flex flex-col gap-2.5 p-3 sm:p-4 border rounded-xl shadow-sm"
      >
        <div class="flex items-center gap-2">
          <div class="relative grow">
            <iconify-icon
              icon="lucide:search"
              class="text-base text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            ></iconify-icon>
            <Input
              class="w-full pl-9"
              type="text"
              placeholder="Search merchant, tag, notes, account, or amount..."
              bind:value={search}
            />
          </div>
          <Button
            variant={activeFilterCount > 0 ? "default" : "outline"}
            size="icon"
            class="shrink-0 relative"
            aria-label="Filter transactions"
            onclick={() => (filtersOpen = true)}
          >
            <iconify-icon icon="lucide:sliders-horizontal" class="text-lg"
            ></iconify-icon>
            {#if activeFilterCount > 0}
              <span
                class="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold grid place-items-center"
              >
                {activeFilterCount}
              </span>
            {/if}
          </Button>
        </div>

        {#if activeFilterCount > 0}
          <div class="flex items-center justify-between text-xs px-1">
            <span class="text-muted-foreground">
              {activeFilterCount} filter{activeFilterCount > 1 ? "s" : ""} active
              · {visibleTransactions.length}
              shown
            </span>
            <Button
              variant="link"
              size="xs"
              type="button"
              onclick={resetFilters}
            >
              Reset all
            </Button>
          </div>
        {/if}
      </div>

      {#if visibleTransactions.length === 0}
        <div class="py-10 text-center text-sm text-muted-foreground">
          No transactions match the selected filters.
        </div>
      {:else}
        {#each groupedMonths as group}
          {@const groupIn = group.items
            .filter((t) => t.amount > 0 && !t.excludeFromCashflow)
            .reduce((a, b) => a + b.amount, 0)}
          {@const groupOut = group.items
            .filter((t) => t.amount < 0 && !t.excludeFromCashflow)
            .reduce((a, b) => a + b.amount, 0)}
          <div class="@container">
            <div
              class="sticky top-0 z-10 mb-2 @2xl:mb-0 bg-[color-mix(in_oklab,var(--muted)_45%,var(--background))] text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <h3 class="font-semibold text-sm">{group.label}</h3>
              <div class="flex gap-2.5 sm:gap-3 text-xs tabular-nums">
                <span>{group.items.length} transaction(s)</span>
                <span>{formatInr(groupOut)}</span>
                <span>
                  +{formatInr(groupIn)}
                </span>
              </div>
            </div>

            <div>
              {#each group.items as t (t.id)}
                <TransactionItem
                  data-tx={t.id}
                  tx={t}
                  account={data.accounts.find((a) => a.id === t.accountId)}
                  checked={selectedTrIds.includes(t.id)}
                  active={showDetailsId === t.id}
                  class={showDetailsId && showDetailsId !== t.id
                    ? "opacity-50 blur-[2px] saturate-[0.2] transition-[filter,opacity]"
                    : ""}
                  onselect={() => toggleSelectedTxn(t.id)}
                  onclick={() => {
                    if (selectedTrIds.length) toggleSelectedTxn(t.id);
                    else openDetails(t);
                  }}
                />
              {/each}
            </div>
          </div>
        {/each}
      {/if}
    </div>

    {#snippet bulkPanel()}
      {@const selectedIn = data.transactions
        .filter((t) => selectedTrIds.includes(t.id) && t.amount > 0)
        .reduce((a, b) => a + b.amount, 0)}
      {@const selectedOut = data.transactions
        .filter((t) => selectedTrIds.includes(t.id) && t.amount < 0)
        .reduce((a, b) => a + b.amount, 0)}
      <div class="flex flex-col gap-3">
        {#if bulkView === "menu"}
          <div class="flex flex-col items-center gap-1.5 pt-1">
            <Badge>{selectedTrIds.length} selected</Badge>
            <div
              class="flex items-center gap-3 text-sm font-semibold tabular-nums"
            >
              {#if selectedIn > 0}
                <span>
                  +{formatInr(selectedIn)}
                </span>
              {/if}
              {#if selectedOut < 0}
                <span class="text-muted-foreground">
                  {formatInr(selectedOut)}
                </span>
              {/if}
              {#if selectedIn === 0 && selectedOut === 0}
                <span class="text-muted-foreground">₹0</span>
              {/if}
            </div>
          </div>

          <div
            class="rounded-xl border bg-background/50 divide-y overflow-hidden"
          >
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => {
                bulkTagQuery = "";
                bulkView = "tag";
              }}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:tag"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span class="grow text-left">Tag all</span>
              <iconify-icon
                icon="lucide:chevron-right"
                class="text-base text-muted-foreground"
              ></iconify-icon>
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => runBulkAction("removeTag")}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:tag"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span>Remove tag</span>
            </Button>
          </div>

          <div
            class="rounded-xl border bg-background/50 divide-y overflow-hidden"
          >
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => {
                bulkMerchantInput = "";
                bulkView = "merchant";
              }}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:store"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span class="grow text-left">Edit merchant</span>
              <iconify-icon
                icon="lucide:chevron-right"
                class="text-base text-muted-foreground"
              ></iconify-icon>
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => runBulkAction("removeMerchant")}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:building-2"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span>Remove merchant</span>
            </Button>
          </div>

          <div
            class="rounded-xl border bg-background/50 divide-y overflow-hidden"
          >
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => runBulkAction("exclude")}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:eye-off"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span>Exclude from cash flow</span>
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={bulkBusy}
              onclick={() => runBulkAction("include")}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:eye"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span>Include in cash flow</span>
            </Button>
          </div>

          <div
            class="rounded-xl border bg-background/50 divide-y overflow-hidden"
          >
            <Button
              variant="ghost"
              type="button"
              onclick={() => {
                selectedTrIds = [];
                bulkView = "menu";
              }}
              class="w-full justify-start"
            >
              <iconify-icon
                icon="lucide:ban"
                class="text-base text-muted-foreground"
              ></iconify-icon>
              <span>Deselect all</span>
            </Button>
            <Button
              variant="ghost"
              type="button"
              onclick={() => (deleteConfirm = { ids: selectedTrIds })}
              class="w-full justify-start text-destructive hover:text-destructive"
            >
              <iconify-icon icon="lucide:trash-2" class="text-base"
              ></iconify-icon>
              <span>Delete selected</span>
            </Button>
          </div>
        {:else if bulkView === "tag"}
          <div class="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onclick={() => (bulkView = "menu")}
            >
              <iconify-icon icon="lucide:arrow-left" class="text-base"
              ></iconify-icon>
              Back
            </Button>
            <span
              class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Tag all
            </span>
          </div>
          <div class="relative">
            <iconify-icon
              icon="lucide:search"
              class="text-base text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            ></iconify-icon>
            <Input
              type="text"
              placeholder="Search tags..."
              class="pl-9"
              bind:value={bulkTagQuery}
            />
          </div>
          <div
            class="rounded-xl border bg-background/50 divide-y max-h-72 overflow-y-auto"
          >
            {#each tags.filter((tag) => tag
                .toLowerCase()
                .includes(bulkTagQuery.trim().toLowerCase())) as tag}
              <Button
                variant="ghost"
                type="button"
                disabled={bulkBusy}
                onclick={() => runBulkAction("tag", tag)}
                class="w-full justify-start"
              >
                <span>{tag}</span>
              </Button>
            {/each}
          </div>
        {:else if bulkView === "merchant"}
          {@const mq = bulkMerchantInput.trim().toLowerCase()}
          {@const filteredMerchants = merchants
            .filter((m) => !mq || m.toLowerCase().includes(mq))
            .slice(0, 15)}
          <div class="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onclick={() => (bulkView = "menu")}
            >
              <iconify-icon icon="lucide:arrow-left" class="text-base"
              ></iconify-icon>
              Back
            </Button>
            <span
              class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Edit merchant
            </span>
          </div>
          <form
            onsubmit={(e) => {
              e.preventDefault();
              if (bulkMerchantInput.trim())
                runBulkAction("merchant", bulkMerchantInput.trim());
            }}
          >
            <Input
              type="text"
              placeholder="Type merchant & press Enter..."
              bind:value={bulkMerchantInput}
            />
          </form>
          <div
            class="rounded-xl border bg-background/50 divide-y max-h-72 overflow-y-auto"
          >
            {#if bulkMerchantInput.trim()}
              <Button
                variant="ghost"
                type="button"
                disabled={bulkBusy}
                onclick={() =>
                  runBulkAction("merchant", bulkMerchantInput.trim())}
                class="w-full justify-start text-primary hover:text-primary"
              >
                <iconify-icon icon="lucide:check" class="text-base"
                ></iconify-icon>
                <span>Set "{bulkMerchantInput.trim()}"</span>
              </Button>
            {/if}
            {#each filteredMerchants as m}
              <Button
                variant="ghost"
                type="button"
                disabled={bulkBusy}
                onclick={() => runBulkAction("merchant", m)}
                class="w-full justify-start"
              >
                {m}
              </Button>
            {/each}
          </div>
        {/if}
      </div>
    {/snippet}

    {#snippet detailsPanel(
      t: (typeof data.transactions)[number],
      panelId: string,
    )}
      {@const acc = data.accounts.find((a) => a.id === t.accountId)}
      {@const billLinked =
        t.tag === "Credit Bill" && t.linkedStatementId !== null}
      <div class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <span
            class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Transaction Details
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            class="shrink-0"
            type="button"
            aria-label="Close details"
            onclick={() => (showDetailsId = 0)}
          >
            <iconify-icon icon="lucide:x" class="text-lg"></iconify-icon>
          </Button>
        </div>

        <form
          id="txn-update-{panelId}"
          class="flex flex-col gap-3"
          action="?/update"
          method="post"
          use:enhance={() =>
            async ({ update }) => {
              await update({ reset: false });
            }}
        >
          <input type="hidden" name="id" value={t.id} />
          <input
            type="hidden"
            name="excludeFromCashflow"
            value={t.excludeFromCashflow ? "on" : ""}
          />

          <div
            class="rounded-xl border bg-background/50 p-4 flex flex-col items-center text-center gap-2"
          >
            <div class="font-bold text-2xl tabular-nums">
              {formatInr(t.amount, { signed: true })}
            </div>

            <Tooltip.Root
              bind:open={
                () => tagHintPanel === panelId,
                (open) => (tagHintPanel = open ? panelId : "")
              }
              disabled={!billLinked}
              disableCloseOnTriggerClick
            >
              <Tooltip.Trigger>
                {#snippet child({ props })}
                  <!-- Touch never hovers, so a tap opens the hint too. -->
                  <span
                    {...props}
                    onclick={() => billLinked && (tagHintPanel = panelId)}
                  >
                    <NativeSelect.Root
                      id="txn-tag"
                      size="sm"
                      class="text-[11px] max-w-48"
                      name="tag"
                      value={t.tag ?? ""}
                      disabled={billLinked}
                      onchange={(e) => e.currentTarget.form?.requestSubmit()}
                    >
                      <NativeSelect.Option value="">
                        Untagged
                      </NativeSelect.Option>
                      {#each tags as tag}
                        <NativeSelect.Option value={tag}>
                          {tag}
                        </NativeSelect.Option>
                      {/each}
                    </NativeSelect.Root>
                  </span>
                {/snippet}
              </Tooltip.Trigger>
              <Tooltip.Content>
                To change the tag, set the card bill to None.
              </Tooltip.Content>
            </Tooltip.Root>
            <!-- A disabled select submits nothing, which would save as Untagged. -->
            {#if billLinked}
              <input type="hidden" name="tag" value={t.tag} />
            {/if}

            <div
              class="w-full border-t pt-2.5 mt-1 flex flex-col gap-1.5 text-xs text-left"
            >
              <div class="flex items-center gap-2 text-muted-foreground">
                <iconify-icon icon="lucide:calendar" class="text-sm"
                ></iconify-icon>
                <span>
                  {formatIst(t.createdAt, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: true,
                  })}
                </span>
              </div>
              {#if acc}
                <div class="flex items-center gap-2 text-muted-foreground">
                  <BankLogo
                    institution={acc.institution}
                    sizeClass="w-3.5 h-3.5"
                  />
                  <span>
                    {t.amount > 0 ? "Credited to" : "Debited from"}
                    <span class="font-mono">**{acc.accountNo.slice(-4)}</span>
                  </span>
                </div>
              {/if}
            </div>
          </div>

          <div
            class="rounded-xl border bg-background/50 p-4 flex flex-col gap-4"
          >
            <div class="flex flex-col gap-1">
              <Label for="txn-merchant">Merchant / Payee / Payer</Label>
              <Input
                id="txn-merchant"
                type="text"
                list="merchant-options"
                name="merchant"
                value={t.merchant ?? ""}
                placeholder="Add merchant..."
                onchange={(e) => e.currentTarget.form?.requestSubmit()}
              />
            </div>

            <!-- Imported transactions stay on their account (shown above), only manual ones can move. -->
            {#if t.source === "manual"}
              <div class="flex flex-col gap-1">
                <Label for="txn-account">Account</Label>
                <NativeSelect.Root
                  id="txn-account"
                  size="sm"
                  class="w-full"
                  name="accountId"
                  value={t.accountId}
                  onchange={(e) => e.currentTarget.form?.requestSubmit()}
                >
                  {#each data.accounts as account}
                    <NativeSelect.Option value={account.id}>
                      {account.productName || account.institution} **{account.accountNo.slice(
                        -4,
                      )}
                    </NativeSelect.Option>
                  {/each}
                </NativeSelect.Root>
              </div>
            {:else}
              <input type="hidden" name="accountId" value={t.accountId} />
            {/if}

            {#if t.tag === "Credit Bill" && data.ccStatements.length > 0}
              <div class="flex flex-col gap-1">
                <Label for="txn-cc">Credit card bill paid (optional)</Label>
                <NativeSelect.Root
                  id="txn-cc"
                  size="sm"
                  class="w-full"
                  name="linkedStatementId"
                  value={t.linkedStatementId ?? ""}
                  onchange={(e) => e.currentTarget.form?.requestSubmit()}
                >
                  <NativeSelect.Option value="">None</NativeSelect.Option>
                  {#each data.ccStatements as stmt}
                    <NativeSelect.Option value={stmt.id}>
                      {stmt.productName || stmt.institution} **{stmt.accountNo.slice(
                        -4,
                      )} · due {formatDate(stmt.dueDate)} · {formatInr(
                        stmt.totalAmountDue,
                      )}
                    </NativeSelect.Option>
                  {/each}
                </NativeSelect.Root>
              </div>
            {/if}

            <Label class="justify-between">
              <span
                class="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <iconify-icon icon="lucide:eye-off" class="text-sm"
                ></iconify-icon>
                Exclude from Cash Flow
              </span>
              <Switch
                size="sm"
                checked={t.excludeFromCashflow}
                onCheckedChange={(checked) => {
                  const updateForm = document.getElementById(
                    `txn-update-${panelId}`,
                  ) as HTMLFormElement | null;
                  const hidden = updateForm?.querySelector<HTMLInputElement>(
                    'input[name="excludeFromCashflow"]',
                  );
                  if (hidden) {
                    hidden.value = checked ? "on" : "";
                    updateForm?.requestSubmit();
                  }
                }}
              />
            </Label>

            <div class="flex flex-col gap-1.5 border-t pt-4">
              <Label for="txn-notes">Notes</Label>
              <Textarea
                id="txn-notes"
                class="w-full"
                placeholder="Something about this transaction you would like to recall later?"
                name="notes"
                value={t.notes ?? ""}
                onchange={(e) => e.currentTarget.form?.requestSubmit()}
              />
            </div>
          </div>
        </form>

        <Button
          variant="ghost"
          size="sm"
          class="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
          type="button"
          onclick={() => (deleteConfirm = { ids: [t.id] })}
        >
          <iconify-icon icon="lucide:trash-2"></iconify-icon>
          Delete transaction
        </Button>
      </div>
    {/snippet}

    <!-- Desktop sticky side panel -->
    {#if selectedTrIds.length}
      <div
        class="hidden sm:flex bg-card flex-col gap-2 w-96 max-w-1/2 p-4 border rounded-xl shadow-sm sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto shrink-0"
        in:fly={{ y: 24, duration: 150 }}
      >
        {@render bulkPanel()}
      </div>
      <!-- Mobile: compact bar so more rows can be selected; sheet opens on demand -->
      {#if !bulkSheetOpen}
        <Button
          size="lg"
          variant="outline"
          class="sm:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 rounded-full shadow-2xl"
          onclick={() => (bulkSheetOpen = true)}
        >
          {selectedTrIds.length} selected
          <iconify-icon icon="lucide:chevron-up"></iconify-icon>
        </Button>
      {/if}
    {:else}
      {#each data.transactions.filter((t) => t.id === showDetailsId) as t (t.id)}
        <div
          class="hidden sm:flex bg-card flex-col w-96 max-w-1/2 p-4 border rounded-xl shadow-sm sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto shrink-0"
          in:fly={{ y: 24, duration: 150 }}
        >
          {@render detailsPanel(t, "desktop")}
        </div>
      {/each}
    {/if}

    <Modal.Root
      mobileOnly
      open={bulkSheetOpen && selectedTrIds.length > 0}
      onOpenChange={(open) => (bulkSheetOpen = open)}
    >
      <Modal.Content showCloseButton={false}>
        <Modal.Header class="sr-only">
          <Modal.Title>Bulk actions</Modal.Title>
        </Modal.Header>
        {@render bulkPanel()}
      </Modal.Content>
    </Modal.Root>

    <Modal.Root
      mobileOnly
      open={!!detailsTx && !selectedTrIds.length}
      onOpenChange={(open) => {
        if (!open) showDetailsId = 0;
      }}
    >
      <Modal.Content showCloseButton={false}>
        <Modal.Header class="sr-only">
          <Modal.Title>Transaction details</Modal.Title>
        </Modal.Header>
        {#if lastDetailsTx}
          {@render detailsPanel(lastDetailsTx, "mobile")}
        {/if}
      </Modal.Content>
    </Modal.Root>
  </div>
</div>

<datalist id="merchant-options">
  {#each merchants as merchant}
    <option value={merchant}></option>
  {/each}
</datalist>

<!-- Add Manual Transaction Modal -->
<Modal.Root
  open={!!deleteConfirm}
  onOpenChange={(open) => {
    if (!open) deleteConfirm = null;
  }}
>
  <Modal.Content class="sm:max-w-sm">
    {#if deleteConfirm}
      {@const count = deleteConfirm.ids.length}
      <Modal.Header>
        <Modal.Title>
          Delete {count === 1 ? "transaction" : `${count} transactions`}?
        </Modal.Title>
        <Modal.Description>This can't be undone.</Modal.Description>
      </Modal.Header>
      <form
        action="?/bulkDelete"
        method="post"
        class="flex justify-end gap-2"
        use:enhance={() => {
          deleteConfirm = null;
          return async ({ update }) => {
            await update();
            selectedTrIds = [];
            bulkView = "menu";
          };
        }}
      >
        <input
          type="hidden"
          name="ids"
          value={JSON.stringify(deleteConfirm.ids)}
        />
        <Button
          type="button"
          variant="outline"
          onclick={() => (deleteConfirm = null)}
        >
          Cancel
        </Button>
        <Button type="submit" variant="destructive">Delete</Button>
      </form>
    {/if}
  </Modal.Content>
</Modal.Root>

<Modal.Root bind:open={addModalOpen}>
  <Modal.Content class="sm:max-w-md">
    <Modal.Header>
      <Modal.Title>Add Manual Transaction</Modal.Title>
    </Modal.Header>
    <form
      class="flex flex-col gap-3"
      action="?/add"
      method="post"
      use:enhance={({ formElement, formData }) => {
        const rawDate = formData.get("date")?.toString();
        if (rawDate) formData.set("date", new Date(rawDate).toISOString());
        return async ({ update, result }) => {
          await update();
          if (result.type === "success") {
            formElement.reset();
            addModalKind = "expense";
            addModalOpen = false;
          }
        };
      }}
    >
      <input type="hidden" name="kind" value={addModalKind} />
      <div class="grid grid-cols-2 gap-2 bg-muted p-1 rounded-xl">
        <Button
          type="button"
          variant={addModalKind === "expense" ? "default" : "ghost"}
          size="sm"
          onclick={() => (addModalKind = "expense")}
        >
          Expense (-)
        </Button>
        <Button
          type="button"
          variant={addModalKind === "income" ? "default" : "ghost"}
          size="sm"
          onclick={() => (addModalKind = "income")}
        >
          Income (+)
        </Button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div class="flex flex-col gap-1">
          <Label for="add-txn-amt">Amount (₹)</Label>
          <Input
            id="add-txn-amt"
            type="number"
            step="0.01"
            min="0.01"
            name="amount"
            placeholder="0.00"
            required
          />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="add-txn-date">Date & Time</Label>
          <Input
            id="add-txn-date"
            type="datetime-local"
            name="date"
            value={new Date(
              Date.now() - new Date().getTimezoneOffset() * 60_000,
            )
              .toISOString()
              .slice(0, 16)}
          />
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="add-txn-acc">Account</Label>
        <NativeSelect.Root
          id="add-txn-acc"
          name="accountId"
          class="w-full"
          required
        >
          {#each data.accounts as acc}
            <NativeSelect.Option value={acc.id}>
              {acc.productName || acc.institution}{acc.type === "savings" ||
              acc.type === "credit"
                ? ` **${acc.accountNo.slice(-4)}`
                : ""}
            </NativeSelect.Option>
          {/each}
        </NativeSelect.Root>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div class="flex flex-col gap-1">
          <Label for="add-txn-merchant">Merchant / Payee</Label>
          <Input
            id="add-txn-merchant"
            type="text"
            name="merchant"
            list="merchant-options"
            placeholder="e.g. Swiggy"
          />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="add-txn-tag">Tag</Label>
          <NativeSelect.Root id="add-txn-tag" name="tag" class="w-full">
            <NativeSelect.Option value="">Auto-detect</NativeSelect.Option>
            {#each tags as tag}
              <NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
            {/each}
          </NativeSelect.Root>
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="add-txn-notes">Notes (optional)</Label>
        <Textarea
          id="add-txn-notes"
          name="notes"
          rows={2}
          placeholder="Add any details..."
        />
      </div>

      <Button class="mt-1" type="submit">Save Transaction</Button>
    </form>
  </Modal.Content>
</Modal.Root>

<!-- Filter Modal -->
<Modal.Root bind:open={filtersOpen}>
  <Modal.Content class="sm:max-w-md">
    <Modal.Header>
      <Modal.Title>Filter transactions</Modal.Title>
    </Modal.Header>

    <div class="flex flex-col gap-4">
      <!-- Source / Accounts -->
      <div class="flex flex-col gap-2">
        <span
          class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Source
        </span>
        <div class="flex flex-wrap gap-1.5">
          <Button
            size="xs"
            variant={params.accountId === "" ? "default" : "outline"}
            type="button"
            onclick={() => (params.accountId = "")}
          >
            All accounts
          </Button>
          {#each data.accounts as acc}
            {@const activeAcc = params.accountId === String(acc.id)}
            <Button
              size="xs"
              variant={activeAcc ? "default" : "outline"}
              type="button"
              onclick={() =>
                (params.accountId = activeAcc ? "" : String(acc.id))}
            >
              <BankLogo institution={acc.institution} sizeClass="w-4 h-4" />
              <span>
                {acc.type === "savings" || acc.type === "credit"
                  ? `**${acc.accountNo.slice(-4)}`
                  : acc.productName || acc.institution}
              </span>
            </Button>
          {/each}
        </div>
      </div>

      <!-- Transaction Type -->
      <div class="flex flex-col gap-2">
        <span
          class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Transaction type
        </span>
        <div class="grid grid-cols-3 gap-1 bg-muted p-1 rounded-xl">
          {#each [{ value: "income", label: "Incoming" }, { value: "expense", label: "Outgoing" }, { value: "all", label: "Both" }] as opt}
            <Button
              size="xs"
              variant={params.filterTransactionType === opt.value
                ? "default"
                : "outline"}
              type="button"
              onclick={() => (params.filterTransactionType = opt.value)}
            >
              {opt.label}
            </Button>
          {/each}
        </div>
      </div>

      <!-- Sort & Time range -->
      <div class="grid grid-cols-2 gap-2.5">
        <div class="flex flex-col gap-1">
          <Label for="m-filter-sort">Sort by</Label>
          <NativeSelect.Root
            id="m-filter-sort"
            size="sm"
            class="w-full"
            bind:value={params.sortBy}
          >
            <NativeSelect.Option value="desc">Newest first</NativeSelect.Option>
            <NativeSelect.Option value="asc">Oldest first</NativeSelect.Option>
            <NativeSelect.Option value="amount_desc">
              High to Low
            </NativeSelect.Option>
            <NativeSelect.Option value="amount_asc">
              Low to High
            </NativeSelect.Option>
          </NativeSelect.Root>
        </div>
        <div class="flex flex-col gap-1">
          <Label for="m-filter-time">Time range</Label>
          <NativeSelect.Root
            id="m-filter-time"
            size="sm"
            class="w-full"
            bind:value={params.timeRange}
          >
            <NativeSelect.Option value="all">All time</NativeSelect.Option>
            <NativeSelect.Option value="this_month">
              This month
            </NativeSelect.Option>
            <NativeSelect.Option value="last_month">
              Last month
            </NativeSelect.Option>
            <NativeSelect.Option value="last_30">
              Last 30 days
            </NativeSelect.Option>
          </NativeSelect.Root>
        </div>
      </div>

      <!-- Tag -->
      <div class="flex flex-col gap-1">
        <Label for="m-filter-tag">Tag</Label>
        <NativeSelect.Root
          id="m-filter-tag"
          size="sm"
          class="w-full"
          bind:value={params.tag}
        >
          <NativeSelect.Option value="">All tags</NativeSelect.Option>
          {#each tags as tag}
            <NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
          {/each}
        </NativeSelect.Root>
      </div>

      <!-- Quick toggles -->
      <div class="flex flex-col gap-2">
        <span
          class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Quick filters
        </span>
        <div class="flex flex-wrap gap-1.5">
          <Button
            variant={params.untagged === "1" ? "default" : "outline"}
            size="sm"
            onclick={() =>
              (params.untagged = params.untagged === "1" ? "" : "1")}
          >
            Untagged
            <Badge variant="secondary">{data.untaggedCount}</Badge>
          </Button>
          <Button
            variant={params.noMerchant === "1" ? "default" : "outline"}
            size="sm"
            onclick={() =>
              (params.noMerchant = params.noMerchant === "1" ? "" : "1")}
          >
            No Merchant
            <Badge variant="secondary">{data.noMerchantCount}</Badge>
          </Button>
          <Button
            variant={excludedOnly ? "default" : "outline"}
            size="sm"
            onclick={() => (excludedOnly = !excludedOnly)}
          >
            <iconify-icon icon="lucide:eye-off" class="text-sm"></iconify-icon>
            Excluded
          </Button>
        </div>
      </div>

      <div class="flex gap-2 pt-2 border-t">
        <Button
          variant="outline"
          class="flex-1"
          disabled={!hasActiveFilters}
          onclick={() => {
            resetFilters();
            filtersOpen = false;
          }}
        >
          Reset
        </Button>
        <Button class="flex-2" onclick={() => (filtersOpen = false)}>
          Show {visibleTransactions.length} transactions
        </Button>
      </div>
    </div>
  </Modal.Content>
</Modal.Root>
