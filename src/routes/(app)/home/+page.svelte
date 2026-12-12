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
	const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
	type NetWorthPoint = { date: string; netWorth: number; label: string };
	let hoveredNetWorth = $state<NetWorthPoint | null>(null);
	const netWorthHistory = $derived.by(() => {
		const included = data.accounts.filter(
			(a) =>
				a.includeInNetWorth &&
				a.status !== 'closed' &&
				(a.type === 'savings' || a.type === 'credit')
		);
		const includedIds = new Set(included.map((a) => a.id));
		const statements = data.accountStatements.filter((s) => includedIds.has(s.accountId));
		const currentYm = monthKey(now);
		const statementMonths = statements
			.map((s) => s.statementDate?.slice(0, 7))
			.filter((ym): ym is string => typeof ym === 'string' && ym <= currentYm);
		const firstYm = statementMonths.length ? statementMonths.sort()[0] : currentYm;
		const [startYear, startMonth] = firstYm.split('-').map(Number);
		const months: string[] = [];
		let year = startYear;
		let month = startMonth;
		while (year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth() + 1)) {
			months.push(`${year}-${String(month).padStart(2, '0')}`);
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
				if (ym === currentYm) {
					balance = account.balance;
				} else {
					for (const statement of statements) {
						if (statement.accountId !== account.id || !statement.statementDate) continue;
						if (statement.statementDate.slice(0, 7) > ym) break;
						balance = account.type === 'credit'
							? statement.totalAmountDue
							: statement.closingBalance;
					}
				}
				if (balance === null || !Number.isFinite(balance)) continue;
				if (account.type === 'credit') debt += Math.max(0, balance);
				else liquid += balance;
			}
			const [pointYear, pointMonth] = ym.split('-').map(Number);
			return {
				date: `${ym}-01`,
				netWorth: Math.round(liquid) - Math.round(debt),
				label: `${new Date(pointYear, pointMonth - 1).toLocaleString('en-US', { month: 'short' })} ${pointYear}`
			};
		});
		return { points, delta: points.at(-1)!.netWorth - points[0].netWorth };
	});

	const currentMonthKey = monthKey(now);

	const availableMonths = $derived.by(() => {
		const map = new Map<string, string>();
		for (const t of data.allTransactions) {
			const k = monthKey(t.createdAt);
			if (!map.has(k)) {
				map.set(k, t.createdAt.toLocaleString('en-US', { month: 'short', year: 'numeric' }));
			}
		}
		return [...map.entries()]
			.sort((a, b) => b[0].localeCompare(a[0]))
			.map(([value, label]) => ({ value, label }));
	});

	let summaryRange = $state(
		untrack(() => {
			const hasCurrent = data.allTransactions.some(
				(t) => !t.excludeFromCashflow && monthKey(t.createdAt) === currentMonthKey
			);
			if (hasCurrent) return currentMonthKey;
			const first = [...data.allTransactions]
				.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
				.find((t) => !t.excludeFromCashflow);
			return first ? monthKey(first.createdAt) : 'all';
		})
	);

	const cashAccounts = $derived(
		data.accounts.filter((a) => a.type !== 'credit' && a.status !== 'closed')
	);
	const creditCards = $derived(
		data.accounts.filter((a) => a.type === 'credit' && a.status !== 'closed')
	);

	let excludedIds = $state<number[]>(
		untrack(() => data.accounts.filter((a) => !a.includeInNetWorth).map((a) => a.id))
	);

	const toggleInclude = (id: number) => {
		excludedIds = excludedIds.includes(id)
			? excludedIds.filter((x) => x !== id)
			: [...excludedIds, id];
	};

	const includedCashAccounts = $derived(
		cashAccounts.filter((a) => a.type === 'savings' && !excludedIds.includes(a.id))
	);
	const includedCash = $derived(includedCashAccounts.reduce((sum, a) => sum + (a.balance || 0), 0));
	const latestCardDues = $derived(
		data.latestCardStatements
			.filter((statement) => !statement.paid && statement.totalAmountDue > 0)
			.sort((a, b) => (b.dueDate ?? '').localeCompare(a.dueDate ?? ''))
	);
	const totalCardDue = $derived(
		latestCardDues.reduce((sum, statement) => sum + statement.totalAmountDue, 0)
	);

	const filteredCashflowTxns = $derived(
		data.allTransactions.filter((t) => {
			if (t.excludeFromCashflow) return false;
			if (summaryRange === 'all') return true;
			return monthKey(t.createdAt) === summaryRange;
		})
	);

	const untaggedInPeriod = $derived(
		filteredCashflowTxns.filter((t) => t.amount < 0 && !t.tag).length
	);

	const monthlyAvg = $derived.by(() => {
		const months = new Map<string, { in: number; out: number }>();
		for (const t of data.allTransactions) {
			if (t.excludeFromCashflow) continue;
			const k = monthKey(t.createdAt);
			const entry = months.get(k) ?? { in: 0, out: 0 };
			if (t.amount > 0) entry.in += t.amount;
			else entry.out += Math.abs(t.amount);
			months.set(k, entry);
		}
		const count = Math.min(months.size, 6);
		if (count < 2) return null;
		const recent = [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
		const avgIn = recent.reduce((s, [, v]) => s + v.in, 0) / recent.length;
		const avgOut = recent.reduce((s, [, v]) => s + v.out, 0) / recent.length;
		return { avgIn, avgOut, count: recent.length };
	});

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

	const formatSmartInr = (val: number) =>
		Math.abs(val).toLocaleString('en-IN', {
			maximumFractionDigits: Math.abs(val) % 1 === 0 ? 0 : 2
		});

	const monthlyPoints = $derived(
		buildMonthlyCashSeries(includedCashAccounts, data.accountStatements ?? [], now)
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
		<div class="bg-card border rounded-2xl px-4 py-2 shadow-sm flex items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
			<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Net Worth</span>
			<span class="text-base font-bold tabular-nums">
				{data.netWorth.netWorth < 0 ? '-' : ''}₹{formatInr(data.netWorth.netWorth)}
			</span>
		</div>
	</div>

	<section class="bg-card rounded-2xl border shadow-sm p-4 sm:p-5 pb-0">
		<div class="flex items-center justify-between gap-2">
			<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Net Worth History</span>
			<span class="text-xs tabular-nums">
				{#if hoveredNetWorth}
					{hoveredNetWorth.label}
				{:else if netWorthHistory.points.length > 1}
					{netWorthHistory.points[0].label} – {netWorthHistory.points.at(-1)?.label}
				{:else}
					{netWorthHistory.points[0]?.label ?? ''}
				{/if}
			</span>
		</div>
		<div class="flex items-baseline justify-between gap-3 mt-1">
			<div class="text-2xl font-bold tabular-nums">
				{(hoveredNetWorth?.netWorth ?? data.netWorth.netWorth) < 0 ? '-' : ''}₹{formatInr(
					hoveredNetWorth?.netWorth ?? data.netWorth.netWorth
				)}
			</div>
			{#if netWorthHistory.points.length > 1}
				<div class="text-xs font-semibold tabular-nums {netWorthHistory.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}">
					{netWorthHistory.delta >= 0 ? '+' : '-'}₹{formatInr(netWorthHistory.delta)}
				</div>
			{/if}
		</div>
		<div class="mt-2 -mx-4 sm:-mx-5 h-32">
			<SparkAreaChart
				data={netWorthHistory.points}
				yKey="netWorth"
				seriesLabel="Net worth"
				bind:hovered={hoveredNetWorth}
				class="h-full w-full aspect-auto"
			/>
		</div>
	</section>

	<!-- Hero Card: Accounts + Cumulative Cash -->
	<section
		class="bg-card rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12"
	>
		<div class="md:col-span-4 p-4 sm:p-5 border-b md:border-b-0 md:border-r flex flex-col gap-3">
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
					No bank or cash accounts yet.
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
							class="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors hover:bg-muted/70"
							class:bg-muted={included}
							class:opacity-50={!included}
						>
							<span
								class="w-4 h-4 rounded-full grid place-items-center text-[10px] shrink-0"
								class:bg-emerald-600={included}
								class:dark:bg-emerald-500={included}
								class:text-white={included}
								class:border={!included}
							>
								{#if included}✓{/if}
							</span>
							<BankLogo institution={account.institution} />
							<div class="grow min-w-0">
								<div class="text-xs font-semibold truncate">
									{account.productName || account.institution}
								</div>
								<div class="text-[11px] opacity-60 font-mono">**{account.accountNo.slice(-4)}</div>
							</div>
							<span class="text-sm font-semibold tabular-nums shrink-0">
								₹{formatInr(account.balance)}
							</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if creditCards.length > 0}
				<div class="mt-auto pt-3 border-t flex items-center justify-between text-xs">
					<span class="uppercase tracking-wider opacity-60 font-semibold">Cards Due</span>
					<a href="/accounts" class="font-semibold tabular-nums hover:underline">
						₹{formatInr(totalCardDue)} ({latestCardDues.length})
					</a>
				</div>
			{/if}
		</div>

		<div class="md:col-span-8 p-4 sm:p-5 pb-0 flex flex-col justify-between">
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

			<div class="mt-4 -mx-4 sm:-mx-5 h-36">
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
			class="lg:col-span-5 bg-card rounded-2xl border shadow-sm p-4 sm:p-5 flex flex-col justify-between gap-4"
		>
			<div class="flex items-center justify-between gap-2">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:swap-vert-rounded" class="text-base" />
					Cash Flow
				</span>
				<NativeSelect.Root bind:value={summaryRange} size="sm" class="rounded-xl">
					{#each availableMonths as m}
						<NativeSelect.Option value={m.value}>{m.label}</NativeSelect.Option>
					{/each}
					<NativeSelect.Option value="all">All Time</NativeSelect.Option>
				</NativeSelect.Root>
			</div>

			<div class="flex flex-col divide-y">
				<div class="py-3 flex items-center justify-between">
					<span
						class="text-xl sm:text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400"
					>
						<span class="text-sm font-medium mr-1">+</span>₹{formatInr(incoming)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Incoming</span>
				</div>
				<div class="py-3 flex items-center justify-between">
					<span class="text-xl sm:text-2xl font-bold tabular-nums">
						<span class="text-sm font-medium mr-1 opacity-60">-</span>₹{formatInr(outgoing)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Outgoing</span>
				</div>
				<div class="py-3 flex items-center justify-between">
					<span class="text-xl sm:text-2xl font-bold tabular-nums">
						{netFlow < 0 ? '-' : '+'}₹{formatInr(netFlow)}
					</span>
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Net</span>
				</div>
			</div>

			{#if monthlyAvg}
				<p class="text-[11px] text-muted-foreground border-t pt-2.5 tabular-nums">
					Monthly avg. +₹{formatInr(monthlyAvg.avgIn)}, -₹{formatInr(monthlyAvg.avgOut)} over last {monthlyAvg.count}
					months.
				</p>
			{/if}
		</section>

		<section
			class="lg:col-span-7 bg-card rounded-2xl border shadow-sm p-4 sm:p-5 flex flex-col gap-4"
		>
			<div class="flex items-center justify-between gap-2">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:pie-chart-outline" class="text-base" />
					Spending Breakdown
				</span>
				<div class="flex items-center gap-3">
					{#if untaggedInPeriod > 0}
						<a
							href="/transactions?untagged=1"
							class="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
						>
							{untaggedInPeriod} untagged
						</a>
					{/if}
					<a href="/transactions" class="text-xs font-semibold opacity-60 hover:opacity-100">
						Explore →
					</a>
				</div>
			</div>

			{#if categoryBreakdown.length === 0}
				<p class="text-sm opacity-60 py-6 text-center">No outgoing transactions for this period.</p>
			{:else}
				<div class="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
					<div class="sm:col-span-7 flex flex-col sm:flex-row items-center gap-4">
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

						<div class="w-full sm:flex-1 min-w-0 flex flex-col gap-1">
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

					<div
						class="sm:col-span-5 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 flex flex-col gap-2"
					>
						<div class="text-[11px] font-semibold uppercase tracking-wider opacity-50">
							Top Merchants
						</div>
						<div class="divide-y">
							{#each topMerchants as m}
								<a
									href="/transactions?q={encodeURIComponent(m.merchant)}"
									class="py-1.5 flex items-center justify-between gap-2 text-xs hover:text-primary transition-colors"
								>
									<span class="truncate font-medium">{m.merchant}</span>
									<span class="font-semibold tabular-nums shrink-0">₹{formatInr(m.total)}</span>
								</a>
							{/each}
						</div>
					</div>
				</div>
			{/if}
		</section>
	</div>

	<!-- Recent Transactions + Upcoming Dues -->
	<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
		<section
			class="lg:col-span-7 bg-card rounded-2xl border shadow-sm p-4 sm:p-5 flex flex-col gap-3"
		>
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
						<a
							href="/transactions?tx={transaction.id}"
							class="py-2.5 px-2 -mx-2 rounded-xl flex items-center gap-2.5 sm:gap-3 hover:bg-muted/60 transition-colors"
						>
							{#if account}
								<BankLogo institution={account.institution} sizeClass="w-7 h-7" />
							{/if}
							<div class="min-w-0 grow">
								<div class="text-sm font-medium truncate">
									{transaction.merchant || transaction.notes || 'Transaction'}
								</div>
								<div class="flex items-center gap-2 text-xs opacity-60 mt-0.5">
									<span>
										{transaction.createdAt.toLocaleString('en-IN', {
											month: 'short',
											day: 'numeric',
											hour: 'numeric',
											minute: '2-digit',
											hour12: true
										})}
									</span>
									{#if transaction.tag}
										<Badge
											variant="secondary"
											class="sm:hidden uppercase text-[9px] px-1.5 py-0 h-4 tracking-wider"
										>
											{transaction.tag}
										</Badge>
									{/if}
								</div>
							</div>
							{#if transaction.tag}
								<Badge
									variant="secondary"
									class="hidden sm:inline-flex uppercase text-[10px] tracking-wider shrink-0"
								>
									{transaction.tag}
								</Badge>
							{/if}
							<span
								class="text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 {transaction.amount >
								0
									? 'text-emerald-600 dark:text-emerald-400'
									: ''}"
							>
								{transaction.amount > 0 ? '+' : '-'}₹{formatSmartInr(transaction.amount)}
							</span>
						</a>
					{/each}
				</div>
			{/if}
		</section>

		<section
			class="lg:col-span-5 bg-card rounded-2xl border shadow-sm p-4 sm:p-5 flex flex-col gap-3"
		>
			<div class="flex items-center justify-between gap-2">
				<span
					class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-60"
				>
					<Icon icon="material-symbols:event-upcoming-outline" class="text-base" />
					Upcoming Dues
				</span>
				<a class="text-xs font-semibold opacity-60 hover:opacity-100" href="/accounts">Cards</a>
			</div>

			{#if latestCardDues.length === 0}
				<p class="text-sm opacity-60 py-6 text-center">No upcoming card bills.</p>
			{:else}
				<div class="flex flex-col divide-y">
					{#each latestCardDues as cycle (cycle.accountId)}
						{@const card = data.accounts.find((a) => a.id === cycle.accountId)}
						{#if card}
							<div class="py-2.5 flex items-center justify-between gap-2 text-sm">
								<div class="flex items-center gap-2.5 min-w-0">
									<BankLogo institution={card.institution} />
									<div class="min-w-0">
										<div class="font-medium truncate">
											{card.productName || card.institution} Bill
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
				</div>
			{/if}
		</section>
	</div>
</div>
