<script lang="ts">
	import { goto } from '$app/navigation';
	import BankLogo from '#lib/components/BankLogo.svelte';
	import SparkAreaChart from '#lib/components/SparkAreaChart.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Chart from '#lib/components/ui/chart/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { buildMonthlyCashSeries, type MonthlyCashPoint } from '#lib/monthlyCash.ts';
	import Icon from '@iconify/svelte';
	import { PieChart } from 'layerchart';
	import { untrack } from 'svelte';

	let { data } = $props();

	const now = new Date();
	const hour = now.getHours();
	const greeting = hour < 12 ? 'GOOD MORNING' : hour < 17 ? 'GOOD AFTERNOON' : 'GOOD EVENING';
	const day = now.getDate();
	const ordinal =
		day % 10 === 1 && day !== 11
			? 'ST'
			: day % 10 === 2 && day !== 12
				? 'ND'
				: day % 10 === 3 && day !== 13
					? 'RD'
					: 'TH';
	const monthName = now.toLocaleString('en-US', { month: 'long' }).toUpperCase();
	const weekday = now.toLocaleString('en-US', { weekday: 'long' }).toUpperCase();
	const firstName = $derived((data.user?.name?.split(' ')[0] ?? 'THERE').toUpperCase());

	let summaryRange = $state<'this_month' | 'last_month' | 'all'>('this_month');

	const cashAccounts = $derived(data.accounts.filter((a) => a.type !== 'credit' && !a.isClosed));
	const creditCards = $derived(data.accounts.filter((a) => a.type === 'credit' && !a.isClosed));

	let excludedIds = $state<number[]>(
		untrack(() => data.accounts.filter((a) => !a.includeInNetWorth).map((a) => a.id))
	);

	const toggleInclude = (id: number) => {
		excludedIds = excludedIds.includes(id)
			? excludedIds.filter((x) => x !== id)
			: [...excludedIds, id];
	};

	const includedCashAccounts = $derived(cashAccounts.filter((a) => !excludedIds.includes(a.id)));
	const includedCash = $derived(includedCashAccounts.reduce((sum, a) => sum + (a.balance || 0), 0));
	const totalCardDue = $derived(creditCards.reduce((sum, a) => sum + (a.balance || 0), 0));

	const filteredCashflowTxns = $derived(
		data.allTransactions.filter((t) => {
			if (t.excludeFromCashflow) return false;
			if (summaryRange === 'all') return true;
			const d = t.createdAt;
			if (summaryRange === 'this_month') {
				return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
			}
			const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
			return d.getFullYear() === prev.getFullYear() && d.getMonth() === prev.getMonth();
		})
	);

	const incoming = $derived(
		filteredCashflowTxns.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)
	);
	const outgoing = $derived(
		filteredCashflowTxns.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0)
	);
	const netFlow = $derived(incoming - outgoing);

	const CATEGORY_COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4'];

	const categoryBreakdown = $derived.by(() => {
		const map = new Map<string, number>();
		for (const t of filteredCashflowTxns) {
			if (t.amount >= 0) continue;
			const cat = t.tag || 'Untagged';
			map.set(cat, (map.get(cat) ?? 0) + Math.abs(t.amount));
		}
		const sorted = [...map.entries()]
			.map(([tag, total]) => ({ tag, total }))
			.sort((a, b) => b.total - a.total);
		const grouped =
			sorted.length > 6
				? [
						...sorted.slice(0, 5),
						{
							tag: 'Other',
							total: sorted.slice(5).reduce((s, item) => s + item.total, 0)
						}
					]
				: sorted;
		return grouped.map((item, i) => ({
			...item,
			pct: outgoing ? Math.round((item.total / outgoing) * 100) : 0,
			color: CATEGORY_COLORS[i % CATEGORY_COLORS.length]
		}));
	});

	const categoryHref = (tag: string) => {
		if (tag === 'Untagged') return '/transactions?untagged=1';
		if (tag === 'Other') return '/transactions?filterTransactionType=debit';
		return `/transactions?tag=${encodeURIComponent(tag)}`;
	};

	const topMerchants = $derived.by(() => {
		const map = new Map<string, number>();
		for (const t of filteredCashflowTxns) {
			if (t.amount >= 0) continue;
			const name = t.merchant || 'Other';
			map.set(name, (map.get(name) ?? 0) + Math.abs(t.amount));
		}
		return [...map.entries()]
			.map(([merchant, total]) => ({ merchant, total }))
			.sort((a, b) => b.total - a.total)
			.slice(0, 5);
	});

	const formatInr = (val: number, maxFrac = 0) =>
		Math.abs(val).toLocaleString('en-IN', {
			maximumFractionDigits: maxFrac
		});

	const monthlyPoints = $derived(
		buildMonthlyCashSeries(includedCashAccounts, data.statementCycles ?? [], now)
	);

	let hoveredPoint = $state<MonthlyCashPoint | null>(null);
	let pieChartCtx = $state<any>(undefined);
	let hoveredCategoryTag = $state<string | null>(null);

	const activeCategory = $derived.by(() => {
		const tag = hoveredCategoryTag ?? pieChartCtx?.tooltip?.data?.tag ?? null;
		return tag ? (categoryBreakdown.find((c) => c.tag === tag) ?? null) : null;
	});

	const categoryChartConfig = $derived(
		Object.fromEntries(
			categoryBreakdown.map((item) => [item.tag, { label: item.tag, color: item.color }])
		) satisfies Chart.ChartConfig
	);
</script>

<div class="flex flex-col gap-5 py-2">
	<!-- Greeting + Net Worth Pill -->
	<div class="px-1 pt-2 flex flex-wrap items-end justify-between gap-3">
		<div>
			<p class="text-xs font-semibold tracking-widest opacity-60">
				{greeting}, {firstName}
			</p>
			<h1 class="text-lg sm:text-xl font-bold tracking-wide mt-0.5">
				IT’S {day}{ordinal} OF {monthName}, A {weekday}
			</h1>
		</div>
		<a
			href="/portfolio"
			class="bg-card border rounded-2xl px-4 py-2 shadow-sm flex items-center gap-3 hover:bg-muted/60 transition-colors"
		>
			<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Net Worth</span>
			<span class="text-base font-bold tabular-nums">
				{data.netWorth.netWorth < 0 ? '-' : ''}₹{formatInr(data.netWorth.netWorth)}
			</span>
		</a>
	</div>

	<!-- Hero Card: Accounts + Cumulative Cash -->
	<section
		class="bg-card rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12"
	>
		<div class="md:col-span-4 p-5 border-b md:border-b-0 md:border-r flex flex-col gap-3">
			<div class="flex items-center justify-between">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:account-balance-outline-rounded" class="text-base" />
					Liquid Accounts
				</span>
				<a class="text-xs font-semibold opacity-60 hover:opacity-100" href="/accounts">See All</a>
			</div>

			{#if cashAccounts.length === 0}
				<div class="text-xs opacity-60 py-2">
					No bank or wallet accounts yet.
					<a href="/accounts" class="text-primary underline underline-offset-4 hover:opacity-80">
						Connect Gmail or upload a statement
					</a>.
				</div>
			{:else}
				<div class="flex flex-col gap-2">
					{#each cashAccounts as account}
						{@const included = !excludedIds.includes(account.id)}
						<button
							type="button"
							onclick={() => toggleInclude(account.id)}
							class="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors"
							class:bg-muted={included}
							class:opacity-50={!included}
						>
							<span
								class="w-4 h-4 rounded-full grid place-items-center text-[10px]"
								class:bg-primary={included}
								class:text-primary-foreground={included}
								class:border={!included}
							>
								{#if included}✓{/if}
							</span>
							<BankLogo institution={account.institution} />
							<div class="grow min-w-0">
								<div class="text-xs font-semibold truncate">
									{account.nickname || account.institution}
								</div>
								<div class="text-[11px] opacity-60 font-mono">**{account.accountNo.slice(-4)}</div>
							</div>
							<span class="text-sm font-semibold tabular-nums">₹{formatInr(account.balance)}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if creditCards.length > 0}
				<div class="mt-auto pt-3 border-t flex items-center justify-between text-xs">
					<span class="uppercase tracking-wider opacity-60 font-semibold">Cards Due</span>
					<a href="/accounts" class="font-semibold tabular-nums hover:underline">
						₹{formatInr(totalCardDue)} ({creditCards.length})
					</a>
				</div>
			{/if}
		</div>

		<div class="md:col-span-8 p-5 pb-0 flex flex-col justify-between">
			<div class="flex items-start justify-between gap-3">
				<div>
					<span
						class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
					>
						₹ Cumulative Cash
					</span>
					<div class="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums mt-2">
						<span class="text-xl align-top mr-0.5 font-semibold opacity-75">₹</span>{formatInr(
							hoveredPoint ? hoveredPoint.balance : includedCash,
							hoveredPoint ? 2 : 0
						)}
					</div>
				</div>
				<span class="text-xs opacity-60 tabular-nums mt-0.5">
					{#if hoveredPoint}
						{hoveredPoint.label} closing
					{:else if monthlyPoints.length > 1}
						{monthlyPoints[0].label} – {monthlyPoints[monthlyPoints.length - 1].label}
					{:else}
						{monthlyPoints[0]?.label ?? ''}
					{/if}
				</span>
			</div>

			<div class="mt-4 -mx-5 h-36">
				<SparkAreaChart
					data={monthlyPoints}
					yKey="balance"
					seriesLabel="Closing balance"
					fractionDigits={2}
					bind:hovered={hoveredPoint}
					class="h-full w-full aspect-auto"
				/>
			</div>
		</div>
	</section>

	<!-- Cash Flow + Spending Summary -->
	<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
		<section
			class="lg:col-span-5 bg-card rounded-2xl border shadow-sm p-5 flex flex-col justify-between gap-4"
		>
			<div class="flex items-center justify-between gap-2">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:swap-vert-rounded" class="text-base" />
					Cash Flow
				</span>
				<NativeSelect.Root bind:value={summaryRange} size="sm" class="rounded-lg">
					<NativeSelect.Option value="this_month">This Month</NativeSelect.Option>
					<NativeSelect.Option value="last_month">Last Month</NativeSelect.Option>
					<NativeSelect.Option value="all">All Time</NativeSelect.Option>
				</NativeSelect.Root>
			</div>

			<div class="flex flex-col divide-y">
				<div class="py-3 flex items-center justify-between">
					<span class="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
						<span class="text-sm font-medium mr-1">+</span>₹{formatInr(incoming)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Incoming</span>
				</div>
				<div class="py-3 flex items-center justify-between">
					<span class="text-2xl font-bold tabular-nums">
						<span class="text-sm font-medium mr-1 opacity-60">-</span>₹{formatInr(outgoing)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Outgoing</span>
				</div>
				<div class="py-3 flex items-center justify-between">
					<span class="text-2xl font-bold tabular-nums">
						{netFlow < 0 ? '-' : '+'}₹{formatInr(netFlow)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Net</span>
				</div>
			</div>
		</section>

		<section class="lg:col-span-7 bg-card rounded-2xl border shadow-sm p-5 flex flex-col gap-4">
			<div class="flex items-center justify-between">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:pie-chart-outline" class="text-base" />
					Spending Breakdown
				</span>
				<a href="/transactions" class="text-xs font-semibold opacity-60 hover:opacity-100">
					Explore →
				</a>
			</div>

			{#if categoryBreakdown.length === 0}
				<p class="text-sm opacity-60 py-6 text-center">No outgoing transactions for this period.</p>
			{:else}
				<div class="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
					<div class="sm:col-span-7 flex items-center gap-4">
						<div class="relative size-36 shrink-0">
							<Chart.Container config={categoryChartConfig} class="size-full aspect-square">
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
										arc: { class: 'cursor-pointer transition-opacity duration-150' }
									}}
									onArcClick={(_e, { data: slice }) => {
										if (slice?.tag) goto(categoryHref(slice.tag));
									}}
								>
									{#snippet tooltip({ context })}
										<Chart.Tooltip hideLabel>
											{#snippet formatter({ value })}
												{@const row = context.tooltip.data}
												<div class="flex flex-1 items-center justify-between gap-4 leading-none">
													<span class="flex items-center gap-1.5 text-muted-foreground">
														<span
															class="size-2 rounded-full shrink-0"
															style="background: {row?.color ?? 'var(--primary)'}"
														></span>
														{row?.tag ?? 'Spent'}
													</span>
													<span class="font-mono font-medium text-foreground tabular-nums">
														₹{formatInr(Number(value ?? 0))} ({row?.pct ?? 0}%)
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
									class="text-[10px] font-medium uppercase tracking-wider opacity-55 truncate max-w-full"
								>
									{activeCategory?.tag ?? 'Total'}
								</span>
								<span class="text-sm font-bold tabular-nums leading-tight mt-0.5">
									₹{formatInr(activeCategory ? activeCategory.total : outgoing)}
								</span>
								{#if activeCategory}
									<span class="text-[10px] opacity-60 tabular-nums">{activeCategory.pct}%</span>
								{/if}
							</div>
						</div>

						<div class="flex-1 min-w-0 flex flex-col gap-1">
							{#each categoryBreakdown as item}
								<a
									href={categoryHref(item.tag)}
									class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-muted/60"
									class:bg-muted={activeCategory?.tag === item.tag}
									onmouseenter={() => (hoveredCategoryTag = item.tag)}
									onmouseleave={() => (hoveredCategoryTag = null)}
								>
									<span class="flex items-center gap-2 min-w-0">
										<span class="size-2 rounded-full shrink-0" style="background: {item.color}"
										></span>
										<span class="font-medium truncate">{item.tag}</span>
									</span>
									<span class="tabular-nums shrink-0 font-semibold">
										₹{formatInr(item.total)}
										<span class="opacity-50 font-normal ml-0.5">{item.pct}%</span>
									</span>
								</a>
							{/each}
						</div>
					</div>

					<div class="sm:col-span-5 sm:border-l sm:pl-5 flex flex-col gap-2">
						<div class="text-[11px] font-semibold uppercase tracking-wider opacity-50">
							Top Merchants
						</div>
						<div class="divide-y">
							{#each topMerchants as m}
								<div class="py-1.5 flex items-center justify-between gap-2 text-xs">
									<span class="truncate font-medium">{m.merchant}</span>
									<span class="font-semibold tabular-nums shrink-0">₹{formatInr(m.total)}</span>
								</div>
							{/each}
						</div>
					</div>
				</div>
			{/if}
		</section>
	</div>

	<!-- Recent Transactions + Upcoming Dues / Recurring -->
	<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
		<section class="lg:col-span-7 bg-card rounded-2xl border shadow-sm p-5 flex flex-col gap-3">
			<div class="flex items-center justify-between">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:receipt-long-outline-rounded" class="text-base" />
					Recent Transactions
				</span>
				<a class="text-xs font-semibold opacity-60 hover:opacity-100" href="/transactions">
					See All
				</a>
			</div>

			{#if data.allTransactions.length === 0}
				<p class="text-sm opacity-60 py-6 text-center">No transactions recorded yet.</p>
			{:else}
				<div class="flex flex-col divide-y">
					{#each data.allTransactions.slice(0, 6) as transaction}
						{@const account = data.accounts.find((a) => a.id === transaction.accountId)}
						<div class="py-2.5 flex items-center gap-3">
							{#if account}
								<BankLogo institution={account.institution} sizeClass="w-7 h-7" />
							{/if}
							<div class="min-w-0 grow">
								<div class="text-sm font-medium truncate">
									{transaction.merchant || transaction.notes || 'Transaction'}
								</div>
								<div class="text-xs opacity-60">
									{transaction.createdAt.toLocaleString('en-IN', {
										month: 'short',
										day: 'numeric',
										hour: 'numeric',
										minute: '2-digit',
										hour12: true
									})}
								</div>
							</div>
							{#if transaction.tag}
								<Badge variant="secondary" class="uppercase text-[10px] tracking-wider">
									{transaction.tag}
								</Badge>
							{/if}
							<span
								class="text-sm font-semibold tabular-nums whitespace-nowrap {transaction.amount > 0
									? 'text-emerald-600 dark:text-emerald-400'
									: ''}"
							>
								{transaction.amount > 0 ? '+' : '-'}₹{formatInr(transaction.amount, 2)}
							</span>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<section class="lg:col-span-5 bg-card rounded-2xl border shadow-sm p-5 flex flex-col gap-3">
			<div class="flex items-center justify-between">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:event-upcoming-outline" class="text-base" />
					Upcoming Dues & Recurring
				</span>
				<a class="text-xs font-semibold opacity-60 hover:opacity-100" href="/accounts">Cards</a>
			</div>

			{#if data.unpaidCycles.length === 0 && data.recurring.length === 0}
				<p class="text-sm opacity-60 py-6 text-center">
					No upcoming card bills or recurring expenses detected yet.
				</p>
			{:else}
				<div class="flex flex-col divide-y">
					{#each data.unpaidCycles.slice(0, 3) as cycle}
						{@const card = data.accounts.find((a) => a.id === cycle.accountId)}
						{#if card && cycle.totalAmountDue > 0}
							<div class="py-2.5 flex items-center justify-between gap-2 text-sm">
								<div class="flex items-center gap-2.5 min-w-0">
									<BankLogo institution={card.institution} />
									<div class="min-w-0">
										<div class="font-medium truncate">
											{card.nickname || card.cardName || card.institution} Bill
										</div>
										<div class="text-xs opacity-60">
											{cycle.dueDate ? `Due ${cycle.dueDate}` : 'Statement due'}
										</div>
									</div>
								</div>
								<span class="font-semibold tabular-nums shrink-0">
									₹{formatInr(cycle.totalAmountDue)}
								</span>
							</div>
						{/if}
					{/each}

					{#each data.recurring.slice(0, 4) as rec}
						<div class="py-2.5 flex items-center justify-between gap-2 text-sm">
							<div class="min-w-0">
								<div class="font-medium truncate">{rec.merchant}</div>
								<div class="text-xs opacity-60">
									{rec.cadence} · Next ~{rec.nextDueDate.toLocaleDateString('en-IN', {
										day: 'numeric',
										month: 'short'
									})}
								</div>
							</div>
							<span class="font-semibold tabular-nums shrink-0">₹{formatInr(rec.amount)}</span>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	</div>
</div>
