<script lang="ts">
	import { enhance } from '$app/forms';
	import { amountToINR } from '#lib';
	import { CUSTOM_ASSET_CATEGORIES, CUSTOM_LIABILITY_CATEGORIES } from '#lib/categories.ts';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { slide } from 'svelte/transition';

	let { data, form } = $props();

	let addInvestment: HTMLDialogElement;
	let addMutualFund: HTMLDialogElement;
	let addFixedDeposit: HTMLDialogElement;
	let addCustomModal: HTMLDialogElement;
	let customKind = $state<'asset' | 'liability'>('asset');
	let customDefaultCat = $state('EPF');

	onMount(() => {
		addInvestment = document.getElementById('addInvestment') as HTMLDialogElement;
		addMutualFund = document.getElementById('addMutualFund') as HTMLDialogElement;
		addFixedDeposit = document.getElementById('addFixedDeposit') as HTMLDialogElement;
		addCustomModal = document.getElementById('addCustomModal') as HTMLDialogElement;
	});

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
		addCustomModal?.showModal();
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

	let hoverIdx = $state<number | null>(null);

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
		const w = 520;
		const h = 132;
		const vals = rawSnaps.map((s) => s.netWorth);
		const min = Math.min(...vals);
		const max = Math.max(...vals);
		const span = max - min || 1;
		const toY = (v: number) => (max === min ? h * 0.5 : h - 18 - ((v - min) / span) * (h - 46));

		const coords = rawSnaps.map((s, i) => {
			const x = rawSnaps.length === 1 ? w : (i / (rawSnaps.length - 1)) * w;
			const y = toY(s.netWorth);
			return {
				...s,
				label: formatSnapDate(s.date),
				x,
				y,
				xPct: (x / w) * 100,
				yPct: (y / h) * 100
			};
		});

		const linePts =
			coords.length === 1
				? [
						{ x: 0, y: coords[0].y },
						{ x: w, y: coords[0].y }
					]
				: coords;
		const line = linePts
			.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
			.join(' ');
		const first = coords[0].netWorth;
		const last = coords[coords.length - 1].netWorth;
		const delta = last - first;
		const deltaPct = first !== 0 ? (delta / Math.abs(first)) * 100 : null;
		return { line, area: `${line} L${w},${h} L0,${h} Z`, coords, delta, deltaPct };
	});

	const hoveredSnap = $derived(
		hoverIdx !== null && historyChart.coords[hoverIdx] ? historyChart.coords[hoverIdx] : null
	);
	const activeNetWorth = $derived(hoveredSnap ? hoveredSnap.netWorth : data.netWorth.netWorth);
	const activeLiquid = $derived(hoveredSnap ? hoveredSnap.liquid : data.netWorth.liquid);
	const activeInv = $derived(
		hoveredSnap ? hoveredSnap.investments : data.netWorth.investments + data.netWorth.customAssets
	);
	const activeDebt = $derived(hoveredSnap ? hoveredSnap.debt : data.netWorth.debt);
	const activeAssets = $derived(activeLiquid + activeInv);

	const handleHistoryPointer = (clientX: number, target: EventTarget | null) => {
		if (!(target instanceof HTMLElement) || historyChart.coords.length === 0) return;
		const rect = target.getBoundingClientRect();
		if (rect.width <= 0) return;
		const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
		hoverIdx =
			historyChart.coords.length === 1 ? 0 : Math.round(ratio * (historyChart.coords.length - 1));
	};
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
			<button
				class="btn btn-sm btn-neutral rounded-xl"
				onclick={() => openCustomModal('asset', 'EPF')}
			>
				<Icon icon="material-symbols:add" /> Add Asset (EPF/Gold/Insurance)
			</button>
			<button
				class="btn btn-sm bg-base-100 border rounded-xl shadow-sm"
				onclick={() => openCustomModal('liability', 'Loan')}
			>
				<Icon icon="material-symbols:add" /> Add Loan / Liability
			</button>
		</div>
	</div>

	<!-- Net Worth Hero Card -->
	<section
		class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12"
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
							class="text-xs font-semibold tabular-nums"
							class:text-success={historyChart.delta >= 0}
							class:text-error={historyChart.delta < 0}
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
					<div class="font-semibold text-sm text-error mt-0.5">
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
					{:else if historyChart.coords.length >= 2}
						{historyChart.coords[0].label} – {historyChart.coords[historyChart.coords.length - 1]
							.label}
					{:else}
						{historyChart.coords[0]?.label ?? ''}
					{/if}
				</span>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="mt-3 -mx-5 relative h-32 select-none cursor-crosshair"
				onmousemove={(e) => handleHistoryPointer(e.clientX, e.currentTarget)}
				ontouchmove={(e) => {
					if (e.touches[0]) handleHistoryPointer(e.touches[0].clientX, e.currentTarget);
				}}
				onmouseleave={() => (hoverIdx = null)}
				ontouchend={() => (hoverIdx = null)}
			>
				<svg viewBox="0 0 520 132" class="w-full h-full block" preserveAspectRatio="none">
					<defs>
						<linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stop-color="#10b981" stop-opacity="0.55" />
							<stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
						</linearGradient>
					</defs>
					<path d={historyChart.area} fill="url(#nwGrad)" />
					<path
						d={historyChart.line}
						fill="none"
						stroke="#059669"
						stroke-width="2"
						vector-effect="non-scaling-stroke"
					/>
				</svg>

				{#each historyChart.coords as pt, idx}
					<span
						class="absolute w-2 h-2 rounded-full bg-emerald-600/70 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform"
						class:scale-0={hoverIdx === idx}
						style="left: clamp(6px, {pt.xPct}%, calc(100% - 6px)); top: {pt.yPct}%;"
					></span>
				{/each}

				{#if hoveredSnap}
					<div
						class="absolute inset-y-0 w-px border-l border-dashed border-base-content/35 pointer-events-none"
						style="left: clamp(6px, {hoveredSnap.xPct}%, calc(100% - 6px));"
					></div>
					<div
						class="absolute w-3 h-3 rounded-full bg-emerald-600 ring-2 ring-base-100 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
						style="left: clamp(6px, {hoveredSnap.xPct}%, calc(100% - 6px)); top: {hoveredSnap.yPct}%;"
					></div>
					<div
						class="absolute top-2 -translate-x-1/2 bg-base-100/95 border shadow-sm rounded-lg px-2.5 py-1 text-xs pointer-events-none whitespace-nowrap z-10"
						style="left: clamp(96px, {hoveredSnap.xPct}%, calc(100% - 96px));"
					>
						<span class="opacity-65 mr-1.5">{hoveredSnap.label}</span>
						<span class="font-semibold tabular-nums">
							{hoveredSnap.netWorth < 0 ? '-' : ''}₹{Math.abs(hoveredSnap.netWorth).toLocaleString(
								'en-IN'
							)}
						</span>
					</div>
				{/if}
			</div>
		</div>
	</section>

	<!-- Stocks -->
	<section class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-5 py-3">
			<span class="font-semibold text-sm uppercase tracking-wider opacity-70">Stocks</span>
			<span class="ml-auto font-bold tabular-nums text-success">{calculateTotal(stocks)}</span>
			<button class="btn btn-ghost btn-square btn-sm" onclick={() => addInvestment.showModal()}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</button>
		</div>

		{#if stocks.length === 0}
			<p class="p-5 text-sm opacity-60">No stocks added yet.</p>
		{:else}
			<div class="flex gap-4 p-4 overflow-auto">
				{#each stocks as stock (stock.id)}
					{@const returns = ((stock.prevClose - stock.amount) / (stock.amount || 1)) * 100}
					<div class="bg-base-100 border rounded-xl p-4 flex flex-col gap-3 w-72 shrink-0">
						<div class="flex justify-between items-center gap-2">
							<span class="font-semibold text-sm truncate">{stock.companyName}</span>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={stock.id} name="id" />
								<button class="btn btn-ghost btn-square btn-xs text-error" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</button>
							</form>
						</div>
						<div class="flex justify-between text-xs opacity-70 tabular-nums">
							<span>Buy: {amountToINR(stock.amount)}</span>
							<span>Qty: {stock.quantity}</span>
						</div>
						<div class="flex justify-between items-end">
							<div>
								<p class="text-[10px] uppercase opacity-60">Current Value</p>
								<p class="text-xl font-bold tabular-nums">
									{amountToINR(stock.quantity * stock.prevClose)}
								</p>
							</div>
							<span
								class="text-sm font-semibold tabular-nums"
								class:text-success={returns >= 0}
								class:text-error={returns < 0}
							>
								{returns >= 0 ? '+' : ''}{returns.toFixed(2)}%
							</span>
						</div>
						{#if stock.chart365dPath}
							<img
								class="-hue-rotate-60 rounded"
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
	<section class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-5 py-3">
			<span class="font-semibold text-sm uppercase tracking-wider opacity-70">Mutual Funds</span>
			<span class="ml-auto font-bold tabular-nums text-success">{calculateTotal(mfs)}</span>
			<button class="btn btn-ghost btn-square btn-sm" onclick={() => addMutualFund.showModal()}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</button>
		</div>
		{#if mfs.length === 0}
			<p class="p-5 text-sm opacity-60">No mutual funds added yet.</p>
		{:else}
			<div class="flex gap-4 p-4 overflow-auto">
				{#each mfs as fund (fund.id)}
					<div class="bg-base-100 border rounded-xl p-4 flex flex-col gap-3 w-72 shrink-0">
						<div class="flex justify-between items-center gap-2">
							<span class="font-semibold text-sm truncate">{fund.name}</span>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={fund.id} name="id" />
								<button class="btn btn-ghost btn-square btn-xs text-error" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</button>
							</form>
						</div>
						<div class="flex justify-between text-xs opacity-70 tabular-nums">
							<span>NAV/Price: {amountToINR(fund.amount)}</span>
							<span>Units: {fund.quantity}</span>
						</div>
						<div>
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
	<section class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
		<div class="flex gap-2 items-center border-b px-5 py-3">
			<span class="font-semibold text-sm uppercase tracking-wider opacity-70">Fixed Deposits</span>
			<span class="ml-auto font-bold tabular-nums text-success">{calculateTotal(fds)}</span>
			<button class="btn btn-ghost btn-square btn-sm" onclick={() => addFixedDeposit.showModal()}>
				<Icon icon="material-symbols:add-circle-outline" class="text-lg" />
			</button>
		</div>
		{#if fds.length === 0}
			<p class="p-5 text-sm opacity-60">No fixed deposits added yet.</p>
		{:else}
			<div class="flex gap-4 p-4 overflow-auto">
				{#each fds as fd (fd.id)}
					{@const rate = fd.interestRate ?? 7}
					<div class="bg-base-100 border rounded-xl p-4 flex flex-col gap-2.5 w-72 shrink-0">
						<div class="flex justify-between items-center gap-2">
							<div class="min-w-0">
								<div class="font-semibold text-sm truncate">{fd.name}</div>
								{#if fd.institution}
									<div class="text-xs opacity-60">{fd.institution}</div>
								{/if}
							</div>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={fd.id} name="id" />
								<button class="btn btn-ghost btn-square btn-xs text-error" type="submit">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</button>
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
								<button class="btn btn-xs btn-outline rounded-lg" type="submit">Renew</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- EPF / PPF / NPS, Insurance & Custom Assets + Liabilities -->
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
		<section class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
			<div class="flex items-center justify-between border-b px-5 py-3">
				<span class="font-semibold text-sm uppercase tracking-wider opacity-70">
					EPF / PPF / NPS, Insurance & Assets
				</span>
				<span class="font-bold tabular-nums text-success">
					₹{data.netWorth.customAssets.toLocaleString('en-IN')}
				</span>
			</div>
			{#if customAssets.length === 0}
				<p class="p-5 text-sm opacity-60">Add EPF, PPF, NPS, Property, Gold, or Insurance cover.</p>
			{:else}
				<div class="divide-y">
					{#each customAssets as item}
						<div class="px-5 py-3 flex items-center justify-between gap-2 text-sm">
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<span class="badge badge-xs badge-ghost uppercase">{item.category}</span>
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
									<button class="btn btn-ghost btn-xs btn-square text-error" type="submit">
										<Icon icon="material-symbols:delete-outline-rounded" />
									</button>
								</form>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<section class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
			<div class="flex items-center justify-between border-b px-5 py-3">
				<span class="font-semibold text-sm uppercase tracking-wider opacity-70">
					Loans & Liabilities
				</span>
				<span class="font-bold tabular-nums text-error">
					-₹{customLiabilities.reduce((s, l) => s + l.amount, 0).toLocaleString('en-IN')}
				</span>
			</div>
			{#if customLiabilities.length === 0}
				<p class="p-5 text-sm opacity-60">No loans or liabilities recorded.</p>
			{:else}
				<div class="divide-y">
					{#each customLiabilities as item}
						<div class="px-5 py-3 flex items-center justify-between gap-2 text-sm">
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<span class="badge badge-xs badge-error badge-outline uppercase">
										{item.category}
									</span>
									<span class="font-medium truncate">{item.name}</span>
								</div>
								{#if item.institution || item.notes}
									<div class="text-xs opacity-60 mt-0.5">
										{item.institution ?? ''}{item.notes ? ` · ${item.notes}` : ''}
									</div>
								{/if}
							</div>
							<div class="flex items-center gap-2 shrink-0">
								<span class="font-semibold tabular-nums text-error">
									-₹{item.amount.toLocaleString('en-IN')}
								</span>
								<form action="?/deleteCustomEntry" method="post" use:enhance>
									<input type="hidden" name="id" value={item.id} />
									<button class="btn btn-ghost btn-xs btn-square text-error" type="submit">
										<Icon icon="material-symbols:delete-outline-rounded" />
									</button>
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
<dialog id="addInvestment" class="modal">
	<div class="modal-box rounded-2xl">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<form
			class="flex flex-col gap-2"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					addInvestment.close();
				};
			}}
		>
			<h3 class="font-bold text-lg">Add Stock</h3>
			<input class="hidden" name="type" value="stocks" />
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Stock</span>
				<select class="select w-full rounded-xl" name="name" required>
					<option disabled selected value="">Select Stock</option>
					{#each data.allStocks ?? [] as e}
						<option value={e.symbol}>{e.companyName}</option>
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Buy Price (₹)</span>
				<input type="number" step="0.01" class="input w-full rounded-xl" name="amount" required />
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Quantity</span>
				<input type="number" class="input w-full rounded-xl" name="quantity" required />
			</label>
			<button class="btn btn-neutral rounded-xl mt-2" type="submit">Save</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<!-- Add Mutual Fund Modal -->
<dialog id="addMutualFund" class="modal">
	<div class="modal-box rounded-2xl">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<form
			class="flex flex-col gap-2"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					addMutualFund.close();
				};
			}}
		>
			<h3 class="font-bold text-lg">Add Mutual Fund</h3>
			<input class="hidden" name="type" value="mf" />
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Fund Name</span>
				<input type="text" class="input w-full rounded-xl" name="name" required />
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">NAV / Unit Price (₹)</span>
				<input type="number" step="0.01" class="input w-full rounded-xl" name="amount" required />
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Units</span>
				<input type="number" class="input w-full rounded-xl" name="quantity" required />
			</label>
			<button class="btn btn-neutral rounded-xl mt-2" type="submit">Save</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<!-- Add Fixed Deposit Modal -->
<dialog id="addFixedDeposit" class="modal">
	<div class="modal-box rounded-2xl">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<form
			class="flex flex-col gap-2"
			action="?/add"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					addFixedDeposit.close();
				};
			}}
		>
			<h3 class="font-bold text-lg">Add Fixed Deposit</h3>
			<input class="hidden" name="type" value="fd" />
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">FD Name</span>
				<input
					type="text"
					class="input w-full rounded-xl"
					name="name"
					placeholder="e.g. Emergency FD"
					required
				/>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Institution</span>
				<input
					type="text"
					class="input w-full rounded-xl"
					name="institution"
					placeholder="HDFC Bank"
				/>
			</label>
			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Principal (₹)</span>
					<input type="number" step="0.01" class="input w-full rounded-xl" name="amount" required />
				</label>
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Interest Rate (%)</span>
					<input
						type="number"
						step="0.1"
						class="input w-full rounded-xl"
						name="interestRate"
						value="7.1"
					/>
				</label>
			</div>
			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Tenure (Years)</span>
					<input type="number" class="input w-full rounded-xl" name="quantity" value="1" required />
				</label>
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Maturity Date</span>
					<input type="date" class="input w-full rounded-xl" name="maturityDate" />
				</label>
			</div>
			<button class="btn btn-neutral rounded-xl mt-2" type="submit">Save</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<!-- Add Custom Asset / Liability Modal -->
<dialog id="addCustomModal" class="modal">
	<div class="modal-box rounded-2xl max-w-md">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<form
			class="flex flex-col gap-3"
			action="?/addCustomEntry"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					addCustomModal.close();
				};
			}}
		>
			<h3 class="font-bold text-lg">
				{customKind === 'liability' ? 'Add Loan / Liability' : 'Add Asset (EPF / Gold / Insurance)'}
			</h3>
			<input type="hidden" name="kind" value={customKind} />
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Category</span>
				<select name="category" class="select w-full rounded-xl" value={customDefaultCat}>
					{#each customKind === 'liability' ? CUSTOM_LIABILITY_CATEGORIES : CUSTOM_ASSET_CATEGORIES as cat}
						<option value={cat}>{cat}</option>
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Name</span>
				<input
					type="text"
					name="name"
					class="input w-full rounded-xl"
					placeholder="e.g. EPF Balance or Term Life Cover"
					required
				/>
			</label>
			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Amount / Value (₹)</span>
					<input type="number" step="0.01" name="amount" class="input w-full rounded-xl" required />
				</label>
				<label class="flex flex-col gap-1">
					<span class="text-xs opacity-75">Renewal / Due Date (optional)</span>
					<input type="date" name="renewalDate" class="input w-full rounded-xl" />
				</label>
			</div>
			<label class="flex flex-col gap-1">
				<span class="text-xs opacity-75">Institution / Notes (optional)</span>
				<input
					type="text"
					name="institution"
					class="input w-full rounded-xl"
					placeholder="EPFO / HDFC Ergo / SBI Home Loan"
				/>
			</label>
			<button class="btn btn-neutral rounded-xl mt-1" type="submit">Save</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>
