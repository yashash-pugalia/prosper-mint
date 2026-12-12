<script lang="ts">
	import { enhance } from '$app/forms';
	import { amountToINR } from '#lib';
	import SparkAreaChart from '#lib/components/SparkAreaChart.svelte';
	import { CUSTOM_ASSET_CATEGORIES, CUSTOM_LIABILITY_CATEGORIES } from '#lib/categories.ts';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import Icon from '@iconify/svelte';
	import { toast } from 'svelte-sonner';
	import { slide } from 'svelte/transition';

	let { data, form } = $props();

	let stockModalOpen = $state(false);
	let mfModalOpen = $state(false);
	let fdModalOpen = $state(false);
	let customModalOpen = $state(false);
	let customKind = $state<'asset' | 'liability'>('asset');
	let customDefaultCat = $state('EPF');

	$effect(() => {
		if (form?.message) toast(form.message);
	});

	const calculateTotal = (inv: typeof data.investments) =>
		amountToINR(
			inv.reduce(
				(s, i) => s + (i.type === 'fd' ? i.amount : i.quantity * (i.prevClose || i.amount)),
				0
			)
		);

	const stocks = $derived(data.investments.filter((i) => i.type === 'stocks'));
	const mfs = $derived(data.investments.filter((i) => i.type === 'mf'));
	const fds = $derived(data.investments.filter((i) => i.type === 'fd'));
	const customAssets = $derived(data.customEntries.filter((e) => e.kind === 'asset'));
	const customLiabilities = $derived(data.customEntries.filter((e) => e.kind === 'liability'));

	function openCustomModal(kind: 'asset' | 'liability', category = 'EPF') {
		customKind = kind;
		customDefaultCat = category;
		customModalOpen = true;
	}

	const MONTH_NAMES = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec'
	];
	const formatSnapDate = (raw: string | Date) => {
		const ymd =
			typeof raw === 'string'
				? raw.slice(0, 10)
				: `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
		const [y, m, d] = ymd.split('-').map(Number);
		const mon = MONTH_NAMES[(m || 1) - 1];
		return d && mon && y ? `${d} ${mon} ${y}` : ymd;
	};

	type SnapPoint = {
		date: string | Date;
		netWorth: number;
		liquid: number;
		investments: number;
		debt: number;
		label: string;
	};

	let hoveredSnap = $state<SnapPoint | null>(null);

	const historyChart = $derived.by(() => {
		const rawSnaps = data.netWorth.snapshots.length
			? data.netWorth.snapshots
			: [
					{
						date: new Date().toISOString().slice(0, 10),
						netWorth: data.netWorth.netWorth,
						liquid: data.netWorth.liquid,
						investments: data.netWorth.investments + data.netWorth.customAssets,
						debt: data.netWorth.debt
					}
				];
		const points: SnapPoint[] = rawSnaps.map((s) => ({
			...s,
			label: formatSnapDate(s.date)
		}));
		const first = points[0].netWorth;
		const last = points[points.length - 1].netWorth;
		const delta = last - first;
		const deltaPct = first !== 0 ? (delta / Math.abs(first)) * 100 : null;
		return { points, delta, deltaPct };
	});

	const activeNetWorth = $derived(hoveredSnap ? hoveredSnap.netWorth : data.netWorth.netWorth);
	const activeLiquid = $derived(hoveredSnap ? hoveredSnap.liquid : data.netWorth.liquid);
	const activeInv = $derived(
		hoveredSnap ? hoveredSnap.investments : data.netWorth.investments + data.netWorth.customAssets
	);
	const activeDebt = $derived(hoveredSnap ? hoveredSnap.debt : data.netWorth.debt);
	const activeAssets = $derived(activeLiquid + activeInv);
</script>

<div class="flex flex-col gap-6 py-2">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold tracking-tight">Portfolio & Net Worth</h1>
			<p class="text-xs opacity-60 mt-0.5">
				Liquid cash, stocks, mutual funds, fixed deposits, retirement (EPF/PPF/NPS) & liabilities
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<Button size="sm" class="rounded-xl" onclick={() => openCustomModal('asset', 'EPF')}>
				<Icon icon="material-symbols:add" /> Add Asset (EPF/Gold/Insurance)
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="bg-card rounded-xl shadow-sm"
				onclick={() => openCustomModal('liability', 'Loan')}
			>
				<Icon icon="material-symbols:add" /> Add Loan / Liability
			</Button>
		</div>
	</div>

	<!-- Net Worth Hero Card -->
	<section
		class="bg-card rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12"
	>
		<div
			class="lg:col-span-5 p-5 border-b lg:border-b-0 lg:border-r flex flex-col justify-between gap-4"
		>
			<div>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
						{hoveredSnap ? `${hoveredSnap.label} Net Worth` : 'Total Net Worth'}
					</span>
					{#if !hoveredSnap && data.netWorth.snapshots.length >= 2}
						<span
							class="text-xs font-semibold tabular-nums {historyChart.delta >= 0
								? 'text-emerald-600 dark:text-emerald-400'
								: 'text-destructive'}"
						>
							{historyChart.delta >= 0 ? '+' : '-'}₹{Math.abs(historyChart.delta).toLocaleString(
								'en-IN'
							)}{historyChart.deltaPct !== null
								? ` (${historyChart.delta >= 0 ? '+' : ''}${historyChart.deltaPct.toFixed(1)}%)`
								: ''}
						</span>
					{/if}
				</div>
				<div class="text-3xl sm:text-4xl font-bold tabular-nums mt-1">
					{activeNetWorth < 0 ? '-' : ''}₹{Math.abs(activeNetWorth).toLocaleString('en-IN')}
				</div>
				<div class="text-xs opacity-60 mt-1 tabular-nums">
					Assets ₹{activeAssets.toLocaleString('en-IN')} · Debt ₹{activeDebt.toLocaleString(
						'en-IN'
					)}
				</div>
			</div>

			<div class="grid grid-cols-3 gap-2 pt-2 border-t text-xs tabular-nums">
				<div>
					<div class="opacity-60">Liquid</div>
					<div class="font-semibold text-sm mt-0.5">₹{activeLiquid.toLocaleString('en-IN')}</div>
				</div>
				<div>
					<div class="opacity-60">Investments</div>
					<div class="font-semibold text-sm mt-0.5">
						₹{activeInv.toLocaleString('en-IN')}
					</div>
				</div>
				<div>
					<div class="opacity-60">Liabilities</div>
					<div class="font-semibold text-sm text-destructive mt-0.5">
						-₹{activeDebt.toLocaleString('en-IN')}
					</div>
				</div>
			</div>
		</div>

		<div class="lg:col-span-7 p-5 pb-0 flex flex-col justify-between">
			<div class="flex items-center justify-between gap-2">
				<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
					Net Worth History
				</span>
				<span class="text-xs opacity-50 tabular-nums">
					{#if hoveredSnap}
						{hoveredSnap.label}
					{:else if historyChart.points.length >= 2}
						{historyChart.points[0].label} – {historyChart.points[historyChart.points.length - 1]
							.label}
					{:else}
						{historyChart.points[0]?.label ?? ''}
					{/if}
				</span>
			</div>

			<div class="mt-3 -mx-5 h-32">
				<SparkAreaChart
					data={historyChart.points}
					yKey="netWorth"
					seriesLabel="Net worth"
					bind:hovered={hoveredSnap}
					class="h-full w-full aspect-auto"
				/>
			</div>
		</div>
	</section>

	<!-- Stocks -->
	<section class="bg-card rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-4 sm:px-5 py-3">
			<Icon
				icon="material-symbols:candlestick-chart-outline-rounded"
				class="text-lg opacity-70 shrink-0"
			/>
			<span class="font-semibold text-sm uppercase tracking-wider opacity-75">Stocks</span>
			{#if stocks.length > 0}
				<span class="text-xs opacity-50 tabular-nums">({stocks.length})</span>
			{/if}
			<span class="ml-auto font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
				{calculateTotal(stocks)}
			</span>
			<Button variant="ghost" size="icon-sm" onclick={() => (stockModalOpen = true)}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</Button>
		</div>

		{#if stocks.length === 0}
			<p class="p-5 text-sm opacity-60">No stocks added yet.</p>
		{:else}
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 p-4">
				{#each stocks as stock (stock.id)}
					{@const returns = ((stock.prevClose - stock.amount) / (stock.amount || 1)) * 100}
					<div class="bg-card border rounded-xl p-4 flex flex-col gap-3">
						<div class="flex justify-between items-center gap-2">
							<span class="font-semibold text-sm truncate">{stock.companyName}</span>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={stock.id} name="id" />
								<Button variant="ghost" size="icon-xs" class="text-destructive" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</Button>
							</form>
						</div>
						<div class="flex justify-between text-xs opacity-70 tabular-nums">
							<span>Buy: {amountToINR(stock.amount)}</span>
							<span>Qty: {stock.quantity}</span>
						</div>
						<div class="flex justify-between items-end mt-auto">
							<div>
								<p class="text-[10px] uppercase opacity-60">Current Value</p>
								<p class="text-xl font-bold tabular-nums">
									{amountToINR(stock.quantity * stock.prevClose)}
								</p>
							</div>
							<span
								class="text-sm font-semibold tabular-nums {returns >= 0
									? 'text-emerald-600 dark:text-emerald-400'
									: 'text-destructive'}"
							>
								{returns >= 0 ? '+' : ''}{returns.toFixed(2)}%
							</span>
						</div>
						{#if stock.chart365dPath}
							<img
								class="-hue-rotate-60 dark:invert dark:hue-rotate-180 rounded-lg"
								transition:slide
								src={stock.chart365dPath}
								alt=""
							/>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Mutual Funds -->
	<section class="bg-card rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-4 sm:px-5 py-3">
			<Icon icon="material-symbols:trending-up-rounded" class="text-lg opacity-70 shrink-0" />
			<span class="font-semibold text-sm uppercase tracking-wider opacity-75">Mutual Funds</span>
			{#if mfs.length > 0}
				<span class="text-xs opacity-50 tabular-nums">({mfs.length})</span>
			{/if}
			<span class="ml-auto font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
				{calculateTotal(mfs)}
			</span>
			<Button variant="ghost" size="icon-sm" onclick={() => (mfModalOpen = true)}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</Button>
		</div>
		{#if mfs.length === 0}
			<p class="p-5 text-sm opacity-60">No mutual funds added yet.</p>
		{:else}
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 p-4">
				{#each mfs as fund (fund.id)}
					<div class="bg-card border rounded-xl p-4 flex flex-col gap-3">
						<div class="flex justify-between items-center gap-2">
							<span class="font-semibold text-sm truncate">{fund.name}</span>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={fund.id} name="id" />
								<Button variant="ghost" size="icon-xs" class="text-destructive" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</Button>
							</form>
						</div>
						<div class="flex justify-between text-xs opacity-70 tabular-nums">
							<span>NAV/Price: {amountToINR(fund.amount)}</span>
							<span>Units: {fund.quantity}</span>
						</div>
						<div class="mt-auto">
							<p class="text-[10px] uppercase opacity-60">Holding Value</p>
							<p class="text-xl font-bold tabular-nums">
								{amountToINR(fund.amount * fund.quantity)}
							</p>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Fixed Deposits -->
	<section class="bg-card rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-4 sm:px-5 py-3">
			<Icon icon="material-symbols:savings-outline-rounded" class="text-lg opacity-70 shrink-0" />
			<span class="font-semibold text-sm uppercase tracking-wider opacity-75">Fixed Deposits</span>
			{#if fds.length > 0}
				<span class="text-xs opacity-50 tabular-nums">({fds.length})</span>
			{/if}
			<span class="ml-auto font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
				{calculateTotal(fds)}
			</span>
			<Button variant="ghost" size="icon-sm" onclick={() => (fdModalOpen = true)}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</Button>
		</div>
		{#if fds.length === 0}
			<p class="p-5 text-sm opacity-60">No fixed deposits added yet.</p>
		{:else}
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 p-4">
				{#each fds as fd (fd.id)}
					{@const rate = fd.interestRate ?? 7}
					<div class="bg-card border rounded-xl p-4 flex flex-col gap-2.5">
						<div class="flex justify-between items-center gap-2">
							<div class="min-w-0">
								<div class="font-semibold text-sm truncate">{fd.name}</div>
								{#if fd.institution}
									<div class="text-xs opacity-60">{fd.institution}</div>
								{/if}
							</div>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={fd.id} name="id" />
								<Button variant="ghost" size="icon-xs" class="text-destructive" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</Button>
							</form>
						</div>
						<div class="flex justify-between text-xs opacity-70 tabular-nums">
							<span>Principal: {amountToINR(fd.amount)}</span>
							<span>{rate}% · {fd.quantity} yr(s)</span>
						</div>
						{#if fd.maturityDate}
							<div class="text-xs opacity-60">Matures: {fd.maturityDate}</div>
						{/if}
						<div class="flex justify-between items-end pt-1">
							<div>
								<p class="text-[10px] uppercase opacity-60">Maturity Value</p>
								<p class="text-xl font-bold tabular-nums">{amountToINR(fd.prevClose)}</p>
							</div>
							<form action="?/renewFd" method="post" use:enhance>
								<input type="hidden" name="id" value={fd.id} />
								<Button variant="outline" size="xs" class="rounded-lg" type="submit">Renew</Button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- EPF / PPF / NPS, Insurance & Custom Assets + Liabilities -->
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
		<section class="bg-card rounded-2xl border shadow-sm overflow-hidden">
			<div class="flex items-center gap-2 border-b px-4 sm:px-5 py-3">
				<Icon icon="material-symbols:shield-outline-rounded" class="text-lg opacity-70 shrink-0" />
				<span class="font-semibold text-sm uppercase tracking-wider opacity-75 truncate">
					EPF / PPF / NPS, Insurance & Assets
				</span>
				<span
					class="ml-auto font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0"
				>
					₹{data.netWorth.customAssets.toLocaleString('en-IN')}
				</span>
				<Button variant="ghost" size="icon-sm" onclick={() => openCustomModal('asset', 'EPF')}>
					<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
				</Button>
			</div>
			{#if customAssets.length === 0}
				<p class="p-5 text-sm opacity-60">Add EPF, PPF, NPS, Property, Gold, or Insurance cover.</p>
			{:else}
				<div class="divide-y">
					{#each customAssets as item}
						<div class="px-5 py-3 flex items-center justify-between gap-2 text-sm">
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<Badge variant="secondary" class="text-[10px] uppercase">{item.category}</Badge>
									<span class="font-medium truncate">{item.name}</span>
								</div>
								{#if item.institution || item.renewalDate}
									<div class="text-xs opacity-60 mt-0.5">
										{item.institution ?? ''}{item.renewalDate
											? ` · Renewal ${item.renewalDate}`
											: ''}
									</div>
								{/if}
							</div>
							<div class="flex items-center gap-2 shrink-0">
								<span class="font-semibold tabular-nums">
									₹{item.amount.toLocaleString('en-IN')}
								</span>
								<form action="?/deleteCustomEntry" method="post" use:enhance>
									<input type="hidden" name="id" value={item.id} />
									<Button variant="ghost" size="icon-xs" class="text-destructive" type="submit">
										<Icon icon="material-symbols:delete-outline-rounded" />
									</Button>
								</form>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<section class="bg-card rounded-2xl border shadow-sm overflow-hidden">
			<div class="flex items-center gap-2 border-b px-4 sm:px-5 py-3">
				<Icon
					icon="material-symbols:credit-score-outline-rounded"
					class="text-lg opacity-70 shrink-0"
				/>
				<span class="font-semibold text-sm uppercase tracking-wider opacity-75 truncate">
					Loans & Liabilities
				</span>
				<span class="ml-auto font-bold tabular-nums text-destructive shrink-0">
					-₹{customLiabilities.reduce((s, l) => s + l.amount, 0).toLocaleString('en-IN')}
				</span>
				<Button variant="ghost" size="icon-sm" onclick={() => openCustomModal('liability', 'Loan')}>
					<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
				</Button>
			</div>
			{#if customLiabilities.length === 0}
				<p class="p-5 text-sm opacity-60">No loans or liabilities recorded.</p>
			{:else}
				<div class="divide-y">
					{#each customLiabilities as item}
						<div class="px-5 py-3 flex items-center justify-between gap-2 text-sm">
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<Badge variant="destructive" class="text-[10px] uppercase">{item.category}</Badge>
									<span class="font-medium truncate">{item.name}</span>
								</div>
								{#if item.institution || item.notes}
									<div class="text-xs opacity-60 mt-0.5">
										{item.institution ?? ''}{item.notes ? ` · ${item.notes}` : ''}
									</div>
								{/if}
							</div>
							<div class="flex items-center gap-2 shrink-0">
								<span class="font-semibold tabular-nums text-destructive">
									-₹{item.amount.toLocaleString('en-IN')}
								</span>
								<form action="?/deleteCustomEntry" method="post" use:enhance>
									<input type="hidden" name="id" value={item.id} />
									<Button variant="ghost" size="icon-xs" class="text-destructive" type="submit">
										<Icon icon="material-symbols:delete-outline-rounded" />
									</Button>
								</form>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	</div>
</div>

<!-- Add Stock Modal -->
<Dialog.Root bind:open={stockModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add Stock</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					stockModalOpen = false;
				};
			}}
		>
			<input type="hidden" name="type" value="stocks" />
			<div class="flex flex-col gap-1.5">
				<Label for="stock-name" class="text-xs">Stock</Label>
				<NativeSelect.Root id="stock-name" name="name" class="w-full" required>
					<NativeSelect.Option disabled selected value="">Select Stock</NativeSelect.Option>
					{#each data.allStocks ?? [] as e}
						<NativeSelect.Option value={e.symbol}>{e.companyName}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="stock-amount" class="text-xs">Buy Price (₹)</Label>
				<Input id="stock-amount" type="number" step="0.01" name="amount" required />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="stock-qty" class="text-xs">Quantity</Label>
				<Input id="stock-qty" type="number" name="quantity" required />
			</div>
			<Button class="mt-1" type="submit">Save</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Add Mutual Fund Modal -->
<Dialog.Root bind:open={mfModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add Mutual Fund</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					mfModalOpen = false;
				};
			}}
		>
			<input type="hidden" name="type" value="mf" />
			<div class="flex flex-col gap-1.5">
				<Label for="mf-name" class="text-xs">Fund Name</Label>
				<Input id="mf-name" type="text" name="name" required />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="mf-amount" class="text-xs">NAV / Unit Price (₹)</Label>
				<Input id="mf-amount" type="number" step="0.01" name="amount" required />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="mf-qty" class="text-xs">Units</Label>
				<Input id="mf-qty" type="number" step="any" name="quantity" required />
			</div>
			<Button class="mt-1" type="submit">Save</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Add Fixed Deposit Modal -->
<Dialog.Root bind:open={fdModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add Fixed Deposit</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					fdModalOpen = false;
				};
			}}
		>
			<input type="hidden" name="type" value="fd" />
			<div class="flex flex-col gap-1.5">
				<Label for="fd-name" class="text-xs">FD Name</Label>
				<Input id="fd-name" type="text" name="name" placeholder="e.g. Emergency FD" required />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="fd-inst" class="text-xs">Institution</Label>
				<Input id="fd-inst" type="text" name="institution" placeholder="HDFC Bank" />
			</div>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1.5">
					<Label for="fd-principal" class="text-xs">Principal (₹)</Label>
					<Input id="fd-principal" type="number" step="0.01" name="amount" required />
				</div>
				<div class="flex flex-col gap-1.5">
					<Label for="fd-rate" class="text-xs">Interest Rate (%)</Label>
					<Input id="fd-rate" type="number" step="0.1" name="interestRate" value="7.1" />
				</div>
			</div>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1.5">
					<Label for="fd-tenure" class="text-xs">Tenure (Years)</Label>
					<Input id="fd-tenure" type="number" name="quantity" value="1" required />
				</div>
				<div class="flex flex-col gap-1.5">
					<Label for="fd-maturity" class="text-xs">Maturity Date</Label>
					<Input id="fd-maturity" type="date" name="maturityDate" />
				</div>
			</div>
			<Button class="mt-1" type="submit">Save</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Add Custom Asset / Liability Modal -->
<Dialog.Root bind:open={customModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>
				{customKind === 'liability' ? 'Add Loan / Liability' : 'Add Asset (EPF / Gold / Insurance)'}
			</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/addCustomEntry"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					customModalOpen = false;
				};
			}}
		>
			<input type="hidden" name="kind" value={customKind} />
			<div class="flex flex-col gap-1.5">
				<Label for="custom-cat" class="text-xs">Category</Label>
				<NativeSelect.Root id="custom-cat" name="category" class="w-full" value={customDefaultCat}>
					{#each customKind === 'liability' ? CUSTOM_LIABILITY_CATEGORIES : CUSTOM_ASSET_CATEGORIES as cat}
						<NativeSelect.Option value={cat}>{cat}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="custom-name" class="text-xs">Name</Label>
				<Input
					id="custom-name"
					type="text"
					name="name"
					placeholder="e.g. EPF Balance or Term Life Cover"
					required
				/>
			</div>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1.5">
					<Label for="custom-amt" class="text-xs">Amount / Value (₹)</Label>
					<Input id="custom-amt" type="number" step="0.01" name="amount" required />
				</div>
				<div class="flex flex-col gap-1.5">
					<Label for="custom-date" class="text-xs">Renewal / Due Date (optional)</Label>
					<Input id="custom-date" type="date" name="renewalDate" />
				</div>
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="custom-inst" class="text-xs">Institution / Notes (optional)</Label>
				<Input
					id="custom-inst"
					type="text"
					name="institution"
					placeholder="EPFO / HDFC Ergo / SBI Home Loan"
				/>
			</div>
			<Button class="mt-1" type="submit">Save</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>
