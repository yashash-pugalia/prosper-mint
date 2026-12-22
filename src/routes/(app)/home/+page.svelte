<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { PieChart } from "layerchart";
  import BankLogo from "#lib/components/BankLogo.svelte";
  import SparkAreaChart from "#lib/components/SparkAreaChart.svelte";
  import TransactionItem from "#lib/components/TransactionItem.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Chart from "#lib/components/ui/chart/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import * as NativeSelect from "#lib/components/ui/native-select/index.js";
  import { formatDate, formatIst, indiaDate } from "#lib/dates.ts";
  import { formatInr } from "#lib/index.ts";

  let { data } = $props();

  const now = new Date();
  const hour = Number(formatIst(now, { hour: "numeric", hourCycle: "h23" }));
  const greeting =
    hour < 12 ? "GOOD MORNING" : hour < 17 ? "GOOD AFTERNOON" : "GOOD EVENING";
  const day = Number(formatIst(now, { day: "numeric" }));
  const ordinal =
    day % 10 === 1 && day !== 11
      ? "ST"
      : day % 10 === 2 && day !== 12
        ? "ND"
        : day % 10 === 3 && day !== 13
          ? "RD"
          : "TH";
  const monthName = formatIst(now, { month: "long" }).toUpperCase();
  const weekday = formatIst(now, { weekday: "long" }).toUpperCase();
  const firstName = $derived(
    (data.user?.name?.split(" ")[0] ?? "THERE").toUpperCase(),
  );
  const monthKey = (d: Date) => indiaDate(d).slice(0, 7);
  const [nowYear, nowMonth] = monthKey(now).split("-").map(Number);
  type NetWorthPoint = {
    date: string;
    netWorth: number;
    label: string;
    tick: string;
  };
  let hoveredNetWorth = $state<NetWorthPoint | null>(null);
  const netWorthHistory = $derived.by(() => {
    const included = data.accounts.filter(
      (a) =>
        !excludedIds.includes(a.id) &&
        (a.type !== "credit" || includeCards) &&
        a.status !== "closed",
    );
    const includedIds = new Set(included.map((a) => a.id));
    const statements = data.accountStatements.filter((s) =>
      includedIds.has(s.accountId),
    );
    const currentYm = monthKey(now);
    const statementMonths = statements
      .map((s) => s.periodEnd?.slice(0, 7))
      .filter((ym): ym is string => typeof ym === "string" && ym <= currentYm);
    const firstYm = statementMonths.length
      ? statementMonths.sort()[0]
      : currentYm;
    const [startYear, startMonth] = firstYm.split("-").map(Number);
    const months: string[] = [];
    let year = startYear;
    let month = startMonth;
    while (year < nowYear || (year === nowYear && month <= nowMonth)) {
      months.push(`${year}-${String(month).padStart(2, "0")}`);
      if (++month > 12) {
        month = 1;
        year++;
      }
    }
    const points = months.slice(-30).map((ym) => {
      let liquid = 0;
      let debt = 0;
      for (const account of included) {
        let balance: number | null = null;
        // shortcut: cash has no statements, so its current balance is used for every month
        if (ym === currentYm || account.type === "cash") {
          balance = account.balance;
        } else {
          for (const statement of statements) {
            if (statement.accountId !== account.id || !statement.periodEnd)
              continue;
            if (statement.periodEnd.slice(0, 7) > ym) break;
            balance =
              account.type === "credit"
                ? statement.totalAmountDue
                : statement.closingBalance;
          }
        }
        if (balance === null || !Number.isFinite(balance)) continue;
        if (account.type === "credit") debt += Math.max(0, balance);
        else liquid += balance;
      }
      const [pointYear, pointMonth] = ym.split("-").map(Number);
      return {
        date: `${ym}-01`,
        netWorth: Math.round(liquid) - Math.round(debt),
        label: `${formatIst(new Date(Date.UTC(pointYear, pointMonth - 1)), { month: "short", timeZone: "UTC" })} ${pointYear}`,
        tick: `${formatIst(new Date(Date.UTC(pointYear, pointMonth - 1)), { month: "short", timeZone: "UTC" })}'${String(pointYear).slice(2)}`,
      };
    });
    return { points };
  });

  const currentMonthKey = monthKey(now);

  const monthLabel = (ym: string) => {
    const [y, m] = ym.split("-").map(Number);
    return formatIst(new Date(Date.UTC(y, m - 1)), {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  const availableMonths = $derived(
    [...new Set(data.cashflow.map((r) => r.ym))]
      .sort((a, b) => b.localeCompare(a))
      .map((value) => ({ value, label: monthLabel(value) })),
  );

  let summaryRange = $state(
    untrack(() => {
      const months = data.cashflow.filter((r) => !r.excluded).map((r) => r.ym);
      if (months.includes(currentMonthKey)) return currentMonthKey;
      return months.length ? months.reduce((a, b) => (a > b ? a : b)) : "all";
    }),
  );

  const cashAccounts = $derived(
    data.accounts.filter((a) => a.type !== "credit" && a.status !== "closed"),
  );
  const creditCards = $derived(
    data.accounts.filter((a) => a.type === "credit" && a.status !== "closed"),
  );

  let excludedIds = $state<number[]>(
    untrack(() =>
      data.accounts.filter((a) => !a.includeInNetWorth).map((a) => a.id),
    ),
  );

  let includeCards = $state(
    untrack(() =>
      data.accounts.some((a) => a.type === "credit" && a.includeInNetWorth),
    ),
  );

  const toggleInclude = (id: number) => {
    excludedIds = excludedIds.includes(id)
      ? excludedIds.filter((x) => x !== id)
      : [...excludedIds, id];
  };

  const latestCardDues = $derived(
    data.latestCardStatements
      .filter((statement) => !statement.paid && statement.totalAmountDue > 0)
      .sort((a, b) => (b.dueDate ?? "").localeCompare(a.dueDate ?? "")),
  );
  const totalCardDue = $derived(
    latestCardDues.reduce(
      (sum, statement) => sum + statement.totalAmountDue,
      0,
    ),
  );

  const filteredCashflow = $derived(
    data.cashflow.filter(
      (r) => !r.excluded && (summaryRange === "all" || r.ym === summaryRange),
    ),
  );

  const untaggedInPeriod = $derived(
    filteredCashflow.filter((r) => !r.tag).reduce((s, r) => s + r.outCount, 0),
  );

  const monthlyAvg = $derived.by(() => {
    const months = new Map<string, { in: number; out: number }>();
    for (const r of data.cashflow) {
      if (r.excluded) continue;
      const entry = months.get(r.ym) ?? { in: 0, out: 0 };
      entry.in += r.inflow;
      entry.out += r.outflow;
      months.set(r.ym, entry);
    }
    const count = Math.min(months.size, 6);
    if (count < 2) return null;
    const recent = [...months.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 6);
    const avgIn = recent.reduce((s, [, v]) => s + v.in, 0) / recent.length;
    const avgOut = recent.reduce((s, [, v]) => s + v.out, 0) / recent.length;
    return { avgIn, avgOut, count: recent.length };
  });

  const incoming = $derived(filteredCashflow.reduce((s, r) => s + r.inflow, 0));
  const outgoing = $derived(
    filteredCashflow.reduce((s, r) => s + r.outflow, 0),
  );
  const netFlow = $derived(incoming - outgoing);

  const CATEGORY_COLORS = [
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "var(--chart-4)",
    "var(--chart-5)",
    "var(--chart-6)",
  ];

  const categoryBreakdown = $derived.by(() => {
    const map = new Map<string, number>();
    for (const r of filteredCashflow) {
      if (r.outflow <= 0) continue;
      const cat = r.tag || "Untagged";
      map.set(cat, (map.get(cat) ?? 0) + r.outflow);
    }
    const sorted = [...map.entries()]
      .map(([tag, total]) => ({ tag, total }))
      .sort((a, b) => b.total - a.total);
    const grouped =
      sorted.length > 6
        ? [
            ...sorted.slice(0, 5),
            {
              tag: "Other",
              total: sorted.slice(5).reduce((s, item) => s + item.total, 0),
            },
          ]
        : sorted;
    return grouped.map((item, i) => ({
      ...item,
      pct: outgoing ? Math.round((item.total / outgoing) * 100) : 0,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
    }));
  });

  const categoryHref = (tag: string) => {
    if (tag === "Untagged") return "/transactions?untagged=1";
    if (tag === "Other") return "/transactions?filterTransactionType=debit";
    return `/transactions?tag=${encodeURIComponent(tag)}`;
  };

  let pieChartCtx = $state<any>(undefined);
  let hoveredCategoryTag = $state<string | null>(null);

  const activeCategory = $derived.by(() => {
    const tag = hoveredCategoryTag ?? pieChartCtx?.tooltip?.data?.tag ?? null;
    return tag ? (categoryBreakdown.find((c) => c.tag === tag) ?? null) : null;
  });

  const categoryChartConfig = $derived(
    Object.fromEntries(
      categoryBreakdown.map((item) => [
        item.tag,
        { label: item.tag, color: item.color },
      ]),
    ) satisfies Chart.ChartConfig,
  );
</script>

<div class="flex flex-col gap-5 py-2 lg:grid lg:grid-cols-12 lg:items-start">
  <div class="contents lg:flex lg:flex-col lg:gap-5 lg:col-span-8 lg:min-w-0">
    <!-- Greeting -->
    <div class="px-1 pt-2 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="text-xs font-semibold tracking-widest text-muted-foreground">
          {greeting}, {firstName}
        </p>
        <h1 class="text-lg sm:text-xl font-bold tracking-wide mt-0.5">
          IT’S {day}{ordinal} OF {monthName}, A {weekday}
        </h1>
      </div>
    </div>

    <!-- Hero Card: Accounts + Net Worth History -->
    <section
      class="bg-card rounded-xl border shadow-sm overflow-hidden grid grid-cols-1 sm:grid-cols-2"
    >
      <div
        class="p-4 sm:p-5 border-b sm:border-b-0 sm:border-r flex flex-col gap-3"
      >
        <div class="flex items-center justify-between">
          <span
            class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            <iconify-icon icon="lucide:landmark" class="text-base"
            ></iconify-icon>
            Liquid Accounts
          </span>
          <Button variant="link" size="xs" href="/accounts">See All</Button>
        </div>

        {#if cashAccounts.length === 0}
          <div
            class="flex flex-col items-start gap-1 text-xs text-muted-foreground py-2"
          >
            No bank or cash accounts yet.
            <Button
              variant="link"
              size="xs"
              href="/accounts"
              class="h-auto p-0"
            >
              Connect accounts
            </Button>
          </div>
        {:else}
          <!-- fixed max height so the layout never shifts; bottom fade + padding hint at scroll -->
          <div
            class="flex flex-col gap-2 max-h-[214px] overflow-y-auto pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-40px),transparent)]"
          >
            {#each cashAccounts as account}
              {@const included = !excludedIds.includes(account.id)}
              <Label
                class="px-3 py-2.5 rounded-xl border text-left transition-colors hover:bg-muted/70 cursor-pointer {included
                  ? 'bg-muted'
                  : 'opacity-50'}"
              >
                <Checkbox
                  checked={included}
                  onCheckedChange={() => toggleInclude(account.id)}
                />
                <BankLogo institution={account.institution} />
                <div class="grow min-w-0">
                  <div class="text-xs font-semibold truncate">
                    {account.productName || account.institution}
                  </div>
                  <div class="text-[11px] text-muted-foreground font-mono">
                    **{account.accountNo.slice(-4)}
                  </div>
                </div>
                <span class="text-sm font-semibold tabular-nums shrink-0">
                  {formatInr(account.balance)}
                </span>
              </Label>
            {/each}
          </div>
        {/if}

        {#if creditCards.length > 0}
          <div
            class="mt-auto flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-colors hover:bg-muted/70"
            class:bg-muted={includeCards}
            class:opacity-50={!includeCards}
          >
            <Label
              class="grow min-w-0 cursor-pointer"
              title="Include cards in net worth"
            >
              <Checkbox bind:checked={includeCards} />
              <iconify-icon icon="lucide:credit-card" class="text-xl shrink-0"
              ></iconify-icon>
              <span class="text-xs font-semibold">
                Cards Due ({latestCardDues.length})
              </span>
            </Label>
            <Button variant="link" size="sm" href="/accounts" class="shrink-0">
              -{formatInr(totalCardDue)}
            </Button>
          </div>
        {/if}
      </div>

      <div class="p-4 sm:p-5 pb-0 flex flex-col justify-between">
        <div class="flex items-start justify-between gap-3">
          <div>
            <span
              class="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Net Worth History
            </span>
            <div
              class="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums mt-2"
            >
              {formatInr(
                (hoveredNetWorth ?? netWorthHistory.points.at(-1))?.netWorth ??
                  0,
              )}
            </div>
          </div>
        </div>

        <div class="mt-4 -mx-4 sm:-mx-5 h-36">
          <SparkAreaChart
            data={netWorthHistory.points}
            yKey="netWorth"
            seriesLabel="Net worth"
            bind:hovered={hoveredNetWorth}
            class="h-full w-full aspect-auto"
          />
        </div>
      </div>
    </section>

    <!-- Cash Flow + Spending -->
    <section
      class="bg-card rounded-xl border shadow-sm p-4 sm:p-5 flex flex-col gap-4"
    >
      <div class="flex items-center justify-between gap-2">
        <span
          class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          <iconify-icon icon="lucide:arrow-up-down" class="text-base"
          ></iconify-icon>
          Cash Flow
        </span>
        <NativeSelect.Root bind:value={summaryRange} size="sm">
          {#each availableMonths as m}
            <NativeSelect.Option value={m.value}>{m.label}</NativeSelect.Option>
          {/each}
          <NativeSelect.Option value="all">All Time</NativeSelect.Option>
        </NativeSelect.Root>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-0">
        <div class="flex flex-col justify-center gap-4 sm:pr-5">
          <div class="grid grid-cols-3 sm:grid-cols-1 gap-2">
            <div class="rounded-xl border p-3 flex flex-col gap-1">
              <span
                class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Incoming
              </span>
              <span class="text-base sm:text-xl font-bold tabular-nums">
                +{formatInr(incoming)}
              </span>
            </div>
            <div class="rounded-xl border p-3 flex flex-col gap-1">
              <span
                class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Outgoing
              </span>
              <span class="text-base sm:text-xl font-bold tabular-nums">
                -{formatInr(outgoing)}
              </span>
            </div>
            <div class="rounded-xl border p-3 flex flex-col gap-1">
              <span
                class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Net
              </span>
              <span class="text-base sm:text-xl font-bold tabular-nums">
                {formatInr(netFlow, { signed: true })}
              </span>
            </div>
          </div>

          {#if monthlyAvg}
            <p class="text-[11px] text-muted-foreground tabular-nums">
              Monthly avg. +{formatInr(monthlyAvg.avgIn)}, -{formatInr(
                monthlyAvg.avgOut,
              )} over last {monthlyAvg.count}
              months.
            </p>
          {/if}
        </div>

        <div class="flex flex-col justify-center gap-4 sm:border-l sm:pl-5">
          {#if categoryBreakdown.length === 0}
            <p class="text-sm text-muted-foreground py-6 text-center">
              No outgoing transactions for this period.
            </p>
          {:else}
            <div>
              <div class="flex flex-col items-center gap-4">
                <div class="relative size-36 shrink-0">
                  <Chart.Container
                    config={categoryChartConfig}
                    class="size-full aspect-square"
                  >
                    <PieChart
                      bind:context={pieChartCtx}
                      data={categoryBreakdown}
                      key="tag"
                      label="tag"
                      value="total"
                      c="color"
                      innerRadius={0.68}
                      cornerRadius={categoryBreakdown.length > 1 ? 4 : 0}
                      padAngle={categoryBreakdown.length > 1 ? 0.03 : 0}
                      props={{
                        arc: {
                          class:
                            "cursor-pointer transition-opacity duration-150",
                        },
                      }}
                      onArcClick={(_e, { data: slice }) => {
                        if (slice?.tag) goto(categoryHref(slice.tag));
                      }}
                    >
                      {#snippet tooltip({ context })}
                        <Chart.Tooltip hideLabel>
                          {#snippet formatter({ value })}
                            {@const row = context.tooltip.data}
                            <div
                              class="flex flex-1 items-center justify-between gap-4 leading-none"
                            >
                              <span
                                class="flex items-center gap-1.5 text-muted-foreground"
                              >
                                <span
                                  class="size-2 rounded-full shrink-0"
                                  style="background: {row?.color ??
                                    'var(--primary)'}"
                                ></span>
                                {row?.tag ?? "Spent"}
                              </span>
                              <span
                                class="font-mono font-medium text-foreground tabular-nums"
                              >
                                {formatInr(Number(value ?? 0))} ({row?.pct ??
                                  0}%)
                              </span>
                            </div>
                          {/snippet}
                        </Chart.Tooltip>
                      {/snippet}
                    </PieChart>
                  </Chart.Container>
                  <div
                    class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3"
                  >
                    <span
                      class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground truncate max-w-full"
                    >
                      {activeCategory?.tag ?? "Total"}
                    </span>
                    <span
                      class="text-sm font-bold tabular-nums leading-tight mt-0.5"
                    >
                      {formatInr(
                        activeCategory ? activeCategory.total : outgoing,
                      )}
                    </span>
                    {#if activeCategory}
                      <span
                        class="text-[10px] text-muted-foreground tabular-nums"
                      >
                        {activeCategory.pct}%
                      </span>
                    {/if}
                  </div>
                </div>

                <div class="w-full min-w-0 flex flex-col gap-1">
                  {#each categoryBreakdown as item}
                    <Button
                      href={categoryHref(item.tag)}
                      variant={activeCategory?.tag === item.tag
                        ? "secondary"
                        : "ghost"}
                      size="sm"
                      class="w-full justify-between"
                      onmouseenter={() => (hoveredCategoryTag = item.tag)}
                      onmouseleave={() => (hoveredCategoryTag = null)}
                    >
                      <span class="flex items-center gap-2 min-w-0">
                        <span
                          class="size-2 rounded-full shrink-0"
                          style="background: {item.color}"
                        ></span>
                        <span class="font-medium truncate">{item.tag}</span>
                      </span>
                      <span class="tabular-nums shrink-0 font-semibold">
                        {formatInr(item.total)}
                        <span class="text-muted-foreground font-normal ml-0.5">
                          {item.pct}%
                        </span>
                      </span>
                    </Button>
                  {/each}
                </div>
              </div>
            </div>
          {/if}
          <div
            class="mt-auto flex items-center justify-between gap-2 text-[11px] text-muted-foreground border-t pt-2.5"
          >
            {#if untaggedInPeriod > 0}
              <Button variant="link" size="xs" href="/transactions?untagged=1">
                {untaggedInPeriod} untagged
              </Button>
            {:else}
              <span>All tagged</span>
            {/if}
            <Button variant="link" size="xs" href="/transactions">
              Explore →
            </Button>
          </div>
        </div>
      </div>
    </section>

    <section
      class="bg-card rounded-xl border shadow-sm p-4 sm:p-5 flex flex-col gap-3"
    >
      <div class="flex items-center justify-between gap-2">
        <span
          class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          <iconify-icon icon="lucide:calendar-clock" class="text-base"
          ></iconify-icon>
          Upcoming Dues
        </span>
        <Button variant="link" size="xs" href="/accounts">Cards</Button>
      </div>

      {#if latestCardDues.length === 0}
        <p class="text-sm text-muted-foreground py-6 text-center">
          No upcoming card bills.
        </p>
      {:else}
        <div class="flex flex-col divide-y">
          {#each latestCardDues as cycle (cycle.accountId)}
            {@const card = data.accounts.find((a) => a.id === cycle.accountId)}
            {#if card}
              <div
                class="py-2.5 flex items-center justify-between gap-2 text-sm"
              >
                <div class="flex items-center gap-2.5 min-w-0">
                  <BankLogo institution={card.institution} />
                  <div class="min-w-0">
                    <div class="font-medium truncate">
                      {card.productName || card.institution} Bill
                    </div>
                    <div class="text-xs text-muted-foreground">
                      {cycle.dueDate
                        ? `Due ${formatDate(cycle.dueDate)}`
                        : "Statement due"}
                    </div>
                  </div>
                </div>
                <span class="font-semibold tabular-nums shrink-0">
                  {formatInr(cycle.totalAmountDue)}
                </span>
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <section class="lg:col-span-4 flex flex-col gap-3">
    <div class="flex items-center justify-between">
      <span
        class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        <iconify-icon icon="lucide:receipt-text" class="text-base"
        ></iconify-icon>
        Recent Transactions
      </span>
      <Button variant="link" size="xs" href="/transactions">See All</Button>
    </div>

    {#if data.transactions.length === 0}
      <p class="text-sm text-muted-foreground py-6 text-center">
        No transactions recorded yet.
      </p>
    {:else}
      <div>
        {#each data.transactions as transaction, i}
          <TransactionItem
            tx={transaction}
            account={data.accounts.find((a) => a.id === transaction.accountId)}
            href="/transactions?tx={transaction.id}"
            class={i < 6 ? "" : "hidden lg:block"}
          />
        {/each}
      </div>
    {/if}
  </section>
</div>
