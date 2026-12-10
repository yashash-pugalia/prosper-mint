<script lang="ts">
	import BankLogo from '#lib/components/BankLogo.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { buildMonthlyCashSeries } from '#lib/monthlyCash.ts';
	import Icon from '@iconify/svelte';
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

	const categoryBreakdown = $derived.by(() => {
		const map = new Map<string, number>();
		for (const t of filteredCashflowTxns) {
			if (t.amount >= 0) continue;
			const cat = t.tag || 'Untagged';
			map.set(cat, (map.get(cat) ?? 0) + Math.abs(t.amount));
		}
		const list = [...map.entries()]
			.map(([tag, total]) => ({ tag, total }))
			.sort((a, b) => b.total - a.total);
		const max = list[0]?.total || 1;
		return list.slice(0, 6).map((item) => ({
			...item,
			pct: outgoing ? Math.round((item.total / outgoing) * 100) : 0,
			barPct: Math.round((item.total / max) * 100)
		}));
	});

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

	let hoverIdx = $state<number | null>(null);

	const monthlyPoints = $derived(
		buildMonthlyCashSeries(includedCashAccounts, data.statementCycles ?? [], now)
	);

	const sparkChart = $derived.by(() => {
		const w = 520;
		const h = 150;
		const vals = monthlyPoints.map((p) => p.balance);
		const min = Math.min(...vals);
		const max = Math.max(...vals);
		const span = max - min || 1;
		const toY = (v: number) => (max === min ? h * 0.5 : h - 22 - ((v - min) / span) * (h - 52));

		const coords = monthlyPoints.map((p, i) => {
			const x = monthlyPoints.length === 1 ? w : (i / (monthlyPoints.length - 1)) * w;
			const y = toY(p.balance);
			return {
				...p,
				x,
				y,
				xPct: (x / w) * 100,
				yPct: (y / h) * 100
			};
		});

		const linePoints =
			coords.length === 1
				? [
						{ x: 0, y: coords[0].y },
						{ x: w, y: coords[0].y }
					]
				: coords;
		const line = linePoints
			.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
			.join(' ');
		const area = `${line} L${w},${h} L0,${h} Z`;
		return { line, area, coords };
	});

	const hoveredPoint = $derived(
		hoverIdx !== null && sparkChart.coords[hoverIdx] ? sparkChart.coords[hoverIdx] : null
	);

	const handleChartPointer = (clientX: number, target: EventTarget | null) => {
		if (!(target instanceof HTMLElement) || sparkChart.coords.length === 0) return;
		const rect = target.getBoundingClientRect();
		if (rect.width <= 0) return;
		const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
		hoverIdx =
			sparkChart.coords.length === 1 ? 0 : Math.round(ratio * (sparkChart.coords.length - 1));
	};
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

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="mt-4 -mx-5 relative h-36 select-none cursor-crosshair"
				onmousemove={(e) => handleChartPointer(e.clientX, e.currentTarget)}
				ontouchmove={(e) => {
					if (e.touches[0]) handleChartPointer(e.touches[0].clientX, e.currentTarget);
				}}
				onmouseleave={() => (hoverIdx = null)}
				ontouchend={() => (hoverIdx = null)}
			>
				<svg viewBox="0 0 520 150" class="w-full h-full block" preserveAspectRatio="none">
					<defs>
						<linearGradient id="cashGrad" x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stop-color="#22c55e" stop-opacity="0.7" />
							<stop offset="100%" stop-color="#22c55e" stop-opacity="0.04" />
						</linearGradient>
					</defs>
					<path d={sparkChart.area} fill="url(#cashGrad)" />
					<path
						d={sparkChart.line}
						fill="none"
						stroke="#16a34a"
						stroke-width="2"
						vector-effect="non-scaling-stroke"
					/>
				</svg>

				{#each sparkChart.coords as pt, idx}
					<span
						class="absolute w-2 h-2 rounded-full bg-green-600/70 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform"
						class:scale-0={hoverIdx === idx}
						style="left: clamp(6px, {pt.xPct}%, calc(100% - 6px)); top: {pt.yPct}%;"
					></span>
				{/each}

				{#if hoveredPoint}
					<div
						class="absolute inset-y-0 w-px border-l border-dashed border-foreground/35 pointer-events-none"
						style="left: clamp(6px, {hoveredPoint.xPct}%, calc(100% - 6px));"
					></div>
					<div
						class="absolute w-3 h-3 rounded-full bg-green-600 ring-2 ring-card -translate-x-1/2 -translate-y-1/2 pointer-events-none"
						style="left: clamp(6px, {hoveredPoint.xPct}%, calc(100% - 6px)); top: {hoveredPoint.yPct}%;"
					></div>
					<div
						class="absolute top-2 -translate-x-1/2 bg-card/95 border shadow-sm rounded-lg px-2.5 py-1 text-xs pointer-events-none whitespace-nowrap z-10"
						style="left: clamp(96px, {hoveredPoint.xPct}%, calc(100% - 96px));"
					>
						<span class="opacity-65 mr-1.5">{hoveredPoint.label}</span>
						<span class="font-semibold tabular-nums">₹{formatInr(hoveredPoint.balance, 2)}</span>
					</div>
				{/if}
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
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
					<div class="flex flex-col gap-2.5">
						<div class="text-[11px] font-semibold uppercase tracking-wider opacity-50">
							By Category
						</div>
						{#each categoryBreakdown as item}
							<div class="flex flex-col gap-1">
								<div class="flex justify-between text-xs">
									<span class="font-medium truncate">{item.tag}</span>
									<span class="tabular-nums opacity-75">
										₹{formatInr(item.total)} ({item.pct}%)
									</span>
								</div>
								<div class="h-1.5 rounded-full bg-muted overflow-hidden">
									<div class="h-full bg-primary rounded-full" style="width: {item.barPct}%"></div>
								</div>
							</div>
						{/each}
					</div>

					<div class="flex flex-col gap-2">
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
