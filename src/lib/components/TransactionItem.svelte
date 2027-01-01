<script lang="ts">
  import BankLogo from "#lib/components/BankLogo.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { formatIst } from "#lib/dates.ts";
  import { formatInr } from "#lib/index.ts";

  type Tx = {
    merchant: string | null;
    notes: string | null;
    amount: number;
    tag: string | null;
    createdAt: Date;
    excludeFromCashflow: boolean | null;
  };
  // Table row when its container is wide, Fold-style card when narrow. Give it an `href` (link) or `onclick`.
  // Pass `onselect` to show a checkbox. Render items as direct siblings so first/last get the rounded list edges.
  let {
    tx,
    account,
    href,
    onclick,
    onselect,
    checked = false,
    active = false,
    class: className = "",
    ...rest
  }: {
    tx: Tx;
    account?: { institution: string; accountNo: string };
    href?: string;
    onclick?: () => void;
    onselect?: () => void;
    checked?: boolean;
    active?: boolean;
    class?: string;
    [key: string]: unknown;
  } = $props();

  const title = $derived(tx.merchant || tx.notes || "Transaction");
  // fixed widths = the minimum each column needs; merchant and tag flex
  const cols = $derived(
    onselect
      ? "grid-cols-[1rem_5.75rem_6rem_minmax(0,1fr)_1rem_auto_4.75rem]"
      : "grid-cols-[5.75rem_6rem_minmax(0,1fr)_1rem_auto_4.75rem]",
  );
</script>

{#snippet check()}
  <div
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
    role="presentation"
  >
    <Checkbox {checked} onCheckedChange={onselect} />
  </div>
{/snippet}

<svelte:element
  this={href ? "a" : "div"}
  {href}
  role={href ? undefined : "button"}
  tabindex={href ? undefined : 0}
  class="@container group/tx block cursor-pointer text-left {className}"
  onclick={href ? undefined : onclick}
  onkeydown={href
    ? undefined
    : (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onclick?.();
        }
      }}
  {...rest}
>
  <div
    class="@2xl:hidden mb-3 group-last/tx:mb-0 flex flex-col rounded-xl border bg-card shadow-sm transition-colors hover:bg-muted/40 {active ||
    checked
      ? 'bg-muted'
      : ''}"
  >
    <div
      class="flex items-center gap-2 min-w-0 px-3 py-2.5 border-b text-sm text-muted-foreground"
    >
      {#if onselect}{@render check()}{/if}
      <span class="truncate grow">{title}</span>
      <span class="whitespace-nowrap shrink-0">
        {formatIst(tx.createdAt, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })}
      </span>
    </div>
    <div class="flex items-center justify-between gap-2 px-3 py-3">
      <span class="text-xl font-bold tabular-nums whitespace-nowrap">
        {formatInr(tx.amount, { signed: true })}
      </span>
      <div class="flex items-center gap-1.5 min-w-0 justify-end">
        {#if tx.tag}
          <Badge variant="secondary" class="truncate max-w-28">
            {tx.tag}
          </Badge>
        {/if}
        {#if tx.excludeFromCashflow}
          <iconify-icon
            icon="lucide:eye-off"
            class="text-sm text-muted-foreground shrink-0"
          ></iconify-icon>
        {/if}
        {#if account}
          <BankLogo institution={account.institution} sizeClass="w-5 h-5" />
        {/if}
      </div>
    </div>
  </div>

  <div
    class="hidden @2xl:grid {cols} items-center gap-3 px-4 py-2.5 border border-t-0 bg-card transition-colors hover:bg-muted/40 group-first/tx:border-t group-first/tx:rounded-t-xl group-last/tx:rounded-b-xl {active ||
    checked
      ? 'bg-muted'
      : ''}"
  >
    {#if onselect}{@render check()}{/if}
    <div>
      <p class="text-sm font-medium whitespace-nowrap">
        {formatIst(tx.createdAt, {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}
      </p>
      <p class="text-xs text-muted-foreground whitespace-nowrap">
        {formatIst(tx.createdAt, {
          hour: "numeric",
          minute: "numeric",
          hour12: true,
        })}
      </p>
    </div>
    <span class="text-base font-semibold tabular-nums whitespace-nowrap">
      {formatInr(tx.amount, { signed: true })}
    </span>
    <div class="min-w-0">
      <div class="font-medium text-sm truncate">{title}</div>
      {#if tx.notes && tx.notes !== tx.merchant}
        <div class="text-xs text-muted-foreground truncate">{tx.notes}</div>
      {/if}
    </div>
    <div class="flex">
      {#if tx.excludeFromCashflow}
        <iconify-icon
          icon="lucide:eye-off"
          class="text-base text-muted-foreground"
        ></iconify-icon>
      {/if}
    </div>
    <div class="justify-self-end">
      {#if tx.tag}
        <Badge variant="secondary" class="max-w-32 truncate">{tx.tag}</Badge>
      {/if}
    </div>
    <div class="flex items-center gap-1.5">
      {#if account}
        <BankLogo institution={account.institution} />
        <span class="text-xs font-mono text-muted-foreground">
          **{account.accountNo.slice(-4)}
        </span>
      {/if}
    </div>
  </div>
</svelte:element>
