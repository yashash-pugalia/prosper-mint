<script lang="ts">
	import { deserialize, enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import BankLogo from '#lib/components/BankLogo.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { fly } from 'svelte/transition';
	import { queryParameters, ssp } from 'sveltekit-search-params';
	import { merchants, tags } from '../store';

	let { form, data } = $props();

	let selectedTrIds = $state<number[]>([]);
	let showDetailsId = $state(0);
	let search = $state('');
	let excludedOnly = $state(false);
	let showRecurring = $state(false);
	let splitAmount = $state('');
	let splitTag = $state('');
	let splitNotes = $state('');

	let addModalOpen = $state(false);
	let groupsModalOpen = $state(false);
	let filtersOpen = $state(false);
	let bulkView = $state<'menu' | 'tag' | 'merchant' | 'group'>('menu');
	let bulkTagQuery = $state('');
	let bulkMerchantInput = $state('');
	let bulkBusy = $state(false);

	const params = queryParameters({
		filterTransactionType: ssp.string('all'),
		sortBy: ssp.string('desc'),
		timeRange: ssp.string('all'),
		accountId: ssp.string(''),
		tag: ssp.string(''),
		groupId: ssp.string(''),
		untagged: ssp.string(''),
		noMerchant: ssp.string('')
	});

	let addModalKind = $state<'expense' | 'income'>('expense');

	function formatInr(amount: number, forceDecimals = false) {
		const abs = Math.abs(amount);
		const frac = forceDecimals || abs % 1 !== 0 ? 2 : 0;
		return abs.toLocaleString('en-IN', {
			minimumFractionDigits: frac,
			maximumFractionDigits: frac
		});
	}

	function openDetails(t: (typeof data.transactions)[number]) {
		showDetailsId = showDetailsId === t.id ? 0 : t.id;
		splitAmount = '';
		splitTag = t.tag ?? '';
		splitNotes = '';
	}

	function toggleSelectedTxn(id: number) {
		selectedTrIds = selectedTrIds.includes(id)
			? selectedTrIds.filter((i) => i !== id)
			: [...selectedTrIds, id];
		if (!selectedTrIds.length) bulkView = 'menu';
	}

	async function runBulkAction(actionType: string, value = '') {
		if (!selectedTrIds.length || bulkBusy) return;
		bulkBusy = true;
		try {
			const body = new FormData();
			body.set('ids', JSON.stringify(selectedTrIds));
			body.set('actionType', actionType);
			body.set('value', value);
			const res = await fetch('?/bulkUpdate', { method: 'POST', body });
			const result = deserialize(await res.text());
			if (result.type === 'success') {
				toast(String((result.data as { message?: string })?.message ?? 'Updated transactions.'));
				await invalidateAll();
				bulkView = 'menu';
			} else if (result.type === 'failure') {
				toast(String((result.data as { message?: string })?.message ?? 'Update failed.'));
			}
		} finally {
			bulkBusy = false;
		}
	}

	const activeFilterCount = $derived(
		[
			excludedOnly,
			params.filterTransactionType !== 'all',
			params.sortBy !== 'desc',
			params.timeRange !== 'all',
			Boolean(params.accountId),
			Boolean(params.tag),
			Boolean(params.groupId),
			params.untagged === '1',
			params.noMerchant === '1'
		].filter(Boolean).length
	);

	const hasActiveFilters = $derived(Boolean(search.trim()) || activeFilterCount > 0);

	function resetFilters() {
		search = '';
		excludedOnly = false;
		params.filterTransactionType = 'all';
		params.sortBy = 'desc';
		params.timeRange = 'all';
		params.accountId = '';
		params.tag = '';
		params.groupId = '';
		params.untagged = '';
		params.noMerchant = '';
	}

	const visibleTransactions = $derived(
		data.transactions.filter((t) => {
			if (excludedOnly && !t.excludeFromCashflow) return false;
			const q = search.trim().toLowerCase();
			if (!q) return true;
			const acc = data.accounts.find((a) => a.id === t.accountId);
			return (
				t.merchant?.toLowerCase().includes(q) ||
				t.tag?.toLowerCase().includes(q) ||
				t.notes?.toLowerCase().includes(q) ||
				acc?.institution.toLowerCase().includes(q) ||
				acc?.accountNo.includes(q)
			);
		})
	);

	const groupedMonths = $derived.by(() => {
		if (params.sortBy === 'amount_desc' || params.sortBy === 'amount_asc') {
			return [{ label: 'All Matching Transactions', items: visibleTransactions }];
		}
		const groups = new Map<string, typeof visibleTransactions>();
		for (const t of visibleTransactions) {
			const label = t.createdAt.toLocaleString('en-US', { month: 'long', year: 'numeric' });
			const arr = groups.get(label) ?? [];
			arr.push(t);
			groups.set(label, arr);
		}
		return [...groups.entries()].map(([label, items]) => ({ label, items }));
	});

	const parentIds = $derived(
		new Set(
			data.transactions.map((t) => t.parentTransactionId).filter((id): id is number => Boolean(id))
		)
	);

	function exportCsv() {
		const header = ['Date', 'Amount', 'Merchant', 'Tag', 'Account', 'Notes'];
		const rows = visibleTransactions.map((t) => {
			const acc = data.accounts.find((a) => a.id === t.accountId);
			return [
				t.createdAt.toISOString(),
				t.amount,
				t.merchant ?? '',
				t.tag ?? '',
				acc ? `${acc.institution} **${acc.accountNo.slice(-4)}` : '',
				t.notes ?? ''
			]
				.map((v) => `"${String(v).replace(/"/g, '""')}"`)
				.join(',');
		});
		const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `prosper-mint-transactions.csv`;
		a.click();
		URL.revokeObjectURL(url);
	}

	$effect(() => {
		if (form?.message) toast(form.message);
	});

	onMount(() => {
		if (!data.accounts.length) {
			toast('Please add an account first');
			goto('/accounts');
			return;
		}
		const initialQ = page.url.searchParams.get('q');
		if (initialQ) search = initialQ;
		const initialTx = Number(page.url.searchParams.get('tx'));
		if (initialTx) {
			const match = data.transactions.find((t) => t.id === initialTx);
			if (match) openDetails(match);
		}
	});
</script>

<div class="flex flex-col gap-3 sm:gap-4 py-1 sm:py-2">
	<!-- Action bar -->
	<div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
		<Button size="sm" class="rounded-xl shrink-0" onclick={() => (addModalOpen = true)}>
			<Icon icon="material-symbols:add-rounded" class="text-base" />
			Add
		</Button>
		<Button
			variant="outline"
			size="sm"
			class="bg-card rounded-xl shrink-0"
			onclick={() => (groupsModalOpen = true)}
		>
			<Icon icon="material-symbols:workspaces-outline" class="text-base" />
			Groups ({data.groups.length})
		</Button>
		<Button
			variant="outline"
			size="sm"
			class="bg-card rounded-xl shrink-0 ml-auto"
			onclick={exportCsv}
		>
			<Icon icon="material-symbols:download" class="text-base" />
			Export
		</Button>
	</div>

	<!-- Recurring Expenses & Refund Groups Summary -->
	{#if data.recurring.length > 0 || data.groups.length > 0}
		<div class="flex flex-wrap gap-2 items-center">
			{#if data.recurring.length > 0}
				<Button
					variant="outline"
					size="sm"
					onclick={() => (showRecurring = !showRecurring)}
					class="bg-card rounded-xl shadow-sm"
				>
					<Icon icon="material-symbols:event-repeat-outline-rounded" />
					{data.recurring.length} Recurring Expense(s)
					<Icon
						icon={showRecurring ? 'material-symbols:expand-less' : 'material-symbols:expand-more'}
					/>
				</Button>
			{/if}

			{#each data.groups as g}
				{@const activeGroup = params.groupId === String(g.id)}
				<Button
					variant={activeGroup ? 'default' : 'outline'}
					size="sm"
					onclick={() => (params.groupId = activeGroup ? '' : String(g.id))}
					class="rounded-xl {activeGroup ? '' : 'bg-card'}"
				>
					<span>{g.kind === 'refund' ? '↩' : '◈'} {g.name}</span>
					<span class="opacity-70 tabular-nums">
						Net ₹{g.netSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
					</span>
				</Button>
			{/each}
		</div>

		{#if showRecurring && data.recurring.length > 0}
			<div
				class="bg-card border rounded-2xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
			>
				{#each data.recurring as rec}
					<div class="border rounded-xl p-3 flex items-center justify-between gap-2">
						<div class="min-w-0">
							<div class="font-semibold text-sm truncate">{rec.merchant}</div>
							<div class="text-xs opacity-60">
								{rec.cadence} · {rec.count}x · Next ~{rec.nextDueDate.toLocaleDateString('en-IN', {
									day: 'numeric',
									month: 'short'
								})}
							</div>
						</div>
						<div class="font-bold text-sm tabular-nums shrink-0">
							₹{rec.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}

	<div class="flex flex-col lg:flex-row gap-4 w-full items-start">
		<div class="bg-card flex flex-col w-full min-w-0 p-3 sm:p-4 gap-3 border rounded-2xl shadow-sm">
			<!-- Search + filter modal trigger -->
			<div class="flex flex-col gap-2.5">
				<div class="flex items-center gap-2">
					<div class="relative grow">
						<Icon
							icon="material-symbols:search-rounded"
							class="text-base opacity-50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
						/>
						<Input
							class="rounded-xl w-full pl-9"
							type="text"
							placeholder="Search transactions..."
							bind:value={search}
						/>
					</div>
					<Button
						variant={activeFilterCount > 0 ? 'default' : 'outline'}
						size="icon"
						class="rounded-xl shrink-0 relative"
						aria-label="Filter transactions"
						onclick={() => (filtersOpen = true)}
					>
						<Icon icon="material-symbols:tune-rounded" class="text-lg" />
						{#if activeFilterCount > 0}
							<span
								class="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold grid place-items-center"
							>
								{activeFilterCount}
							</span>
						{/if}
					</Button>
				</div>

				{#if activeFilterCount > 0}
					<div class="flex items-center justify-between text-xs px-1">
						<span class="text-muted-foreground">
							{activeFilterCount} filter{activeFilterCount > 1 ? 's' : ''} active · {visibleTransactions.length}
							shown
						</span>
						<button
							type="button"
							class="font-semibold text-primary hover:underline"
							onclick={resetFilters}
						>
							Reset all
						</button>
					</div>
				{/if}
			</div>

			{#if visibleTransactions.length === 0}
				<div class="py-10 text-center text-sm opacity-60">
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
					<div class="border-t pt-3">
						<div class="flex flex-wrap items-center justify-between gap-2 px-1 sm:px-2 pb-2">
							<h3 class="font-semibold text-sm">{group.label}</h3>
							<div class="flex gap-2.5 sm:gap-3 text-xs opacity-70 tabular-nums">
								<span>{group.items.length} transaction(s)</span>
								<span>-₹{formatInr(groupOut)}</span>
								<span class="text-emerald-600 dark:text-emerald-400">
									+₹{formatInr(groupIn)}
								</span>
							</div>
						</div>

						<!-- Mobile transaction cards (Fold-style 2-row card) -->
						<div class="sm:hidden flex flex-col gap-2">
							{#each group.items as t (t.id)}
								{@const acc = data.accounts.find((a) => a.id === t.accountId)}
								{@const grp = t.groupId ? data.groups.find((g) => g.id === t.groupId) : null}
								<div
									role="button"
									tabindex="0"
									class="flex flex-col gap-2 p-3 rounded-xl border bg-background/50 text-left transition-colors cursor-pointer {t.excludeFromCashflow
										? 'opacity-65'
										: ''} {showDetailsId === t.id
										? 'bg-muted border-primary/40'
										: 'hover:bg-muted/40'}"
									onclick={() => {
										if (selectedTrIds.length) toggleSelectedTxn(t.id);
										else openDetails(t);
									}}
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											if (selectedTrIds.length) toggleSelectedTxn(t.id);
											else openDetails(t);
										}
									}}
								>
									<div class="flex items-center gap-2 min-w-0">
										<div
											onclick={(e) => e.stopPropagation()}
											onkeydown={(e) => e.stopPropagation()}
											role="presentation"
										>
											<Checkbox
												checked={selectedTrIds.includes(t.id)}
												onCheckedChange={() => toggleSelectedTxn(t.id)}
											/>
										</div>
										<span class="font-medium text-sm truncate grow">
											{t.merchant || t.notes || 'Transaction'}
										</span>
										<span class="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">
											{t.createdAt.toLocaleString('default', {
												month: 'short',
												day: 'numeric',
												hour: 'numeric',
												minute: '2-digit',
												hour12: true
											})}
										</span>
									</div>

									<div class="flex items-center justify-between gap-2 pl-6">
										<span
											class="text-base font-bold tabular-nums whitespace-nowrap {t.amount > 0
												? 'text-emerald-600 dark:text-emerald-400'
												: ''}"
										>
											{t.amount > 0 ? '+' : '-'} ₹{formatInr(t.amount)}
										</span>
										<div class="flex items-center gap-1.5 min-w-0 justify-end">
											{#if t.tag}
												<Badge
													variant="secondary"
													class="uppercase text-[10px] tracking-wider truncate max-w-28"
												>
													{t.tag}
												</Badge>
											{/if}
											{#if grp}
												<Badge variant="outline" class="text-[10px] truncate max-w-20">
													{grp.name}
												</Badge>
											{/if}
											{#if t.parentTransactionId || parentIds.has(t.id)}
												<Badge
													variant="outline"
													class="text-[10px] border-sky-500/40 text-sky-600 dark:text-sky-400"
												>
													Split
												</Badge>
											{/if}
											{#if t.excludeFromCashflow}
												<Icon
													icon="material-symbols:visibility-off-outline-rounded"
													class="text-sm opacity-60 shrink-0"
												/>
											{/if}
											{#if acc}
												<BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
											{/if}
										</div>
									</div>
								</div>
							{/each}
						</div>

						<!-- Desktop table -->
						<div class="hidden sm:block">
							<Table.Root>
								<Table.Header class="sr-only">
									<Table.Row>
										<Table.Head>Select</Table.Head>
										<Table.Head>Date</Table.Head>
										<Table.Head>Amount</Table.Head>
										<Table.Head>Merchant/Payee/Payer</Table.Head>
										<Table.Head>Tag</Table.Head>
										<Table.Head>Account</Table.Head>
										<Table.Head>Extra Info</Table.Head>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each group.items as t (t.id)}
										{@const acc = data.accounts.find((a) => a.id === t.accountId)}
										{@const grp = t.groupId ? data.groups.find((g) => g.id === t.groupId) : null}
										<Table.Row
											class="cursor-pointer {t.excludeFromCashflow
												? 'opacity-65'
												: ''} {showDetailsId === t.id ? 'bg-muted' : ''}"
											onclick={() => {
												if (selectedTrIds.length) toggleSelectedTxn(t.id);
												else openDetails(t);
											}}
										>
											<Table.Cell class="w-10" onclick={(e) => e.stopPropagation()}>
												<Checkbox
													checked={selectedTrIds.includes(t.id)}
													onCheckedChange={() => toggleSelectedTxn(t.id)}
												/>
											</Table.Cell>
											<Table.Cell class="w-32">
												<p class="text-sm font-medium whitespace-nowrap">
													{t.createdAt.toLocaleString('default', {
														month: 'short',
														day: 'numeric',
														year: 'numeric'
													})}
												</p>
												<p class="text-xs font-light whitespace-nowrap opacity-65">
													{t.createdAt.toLocaleString('default', {
														hour: 'numeric',
														minute: 'numeric',
														hour12: true
													})}
												</p>
											</Table.Cell>
											<Table.Cell
												class="whitespace-nowrap text-base font-semibold tabular-nums {t.amount > 0
													? 'text-emerald-600 dark:text-emerald-400'
													: ''}"
											>
												{t.amount > 0 ? '+' : '-'}₹{formatInr(t.amount)}
											</Table.Cell>
											<Table.Cell class="max-w-64">
												<div class="font-medium text-sm truncate">
													{t.merchant || t.notes || 'Transaction'}
												</div>
												{#if t.notes && t.notes !== t.merchant}
													<div class="text-xs opacity-50 truncate">{t.notes}</div>
												{/if}
											</Table.Cell>
											<Table.Cell>
												<div class="flex flex-wrap gap-1 items-center">
													{#if t.tag}
														<Badge variant="secondary" class="uppercase text-[10px] tracking-wider">
															{t.tag}
														</Badge>
													{/if}
													{#if grp}
														<Badge variant="outline" class="text-[10px]">{grp.name}</Badge>
													{/if}
													{#if t.parentTransactionId || parentIds.has(t.id)}
														<Badge
															variant="outline"
															class="text-[10px] border-sky-500/40 text-sky-600 dark:text-sky-400"
														>
															Split
														</Badge>
													{/if}
												</div>
											</Table.Cell>
											<Table.Cell>
												{#if acc}
													<div class="flex items-center gap-1.5">
														<BankLogo institution={acc.institution} />
														<span class="text-xs font-mono opacity-60">
															**{acc.accountNo.slice(-4)}
														</span>
													</div>
												{/if}
											</Table.Cell>
											<Table.Cell class="w-10 text-right">
												<div class="flex items-center justify-end gap-1 opacity-60">
													{#if t.excludeFromCashflow}
														<Icon
															icon="material-symbols:visibility-off-outline-rounded"
															class="text-base"
														/>
													{/if}
													{#if showDetailsId === t.id}
														<Icon
															icon="material-symbols:arrow-right-rounded"
															class="text-lg opacity-100"
														/>
													{/if}
												</div>
											</Table.Cell>
										</Table.Row>
									{/each}
								</Table.Body>
							</Table.Root>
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
				{#if bulkView === 'menu'}
					<div class="flex flex-col items-center gap-1.5 pt-1">
						<Badge class="px-3.5 py-1 text-xs rounded-full">{selectedTrIds.length} selected</Badge>
						<div class="flex items-center gap-3 text-sm font-semibold tabular-nums">
							{#if selectedIn > 0}
								<span class="text-emerald-600 dark:text-emerald-400">
									+₹{formatInr(selectedIn)}
								</span>
							{/if}
							{#if selectedOut < 0}
								<span class="text-muted-foreground">-₹{formatInr(selectedOut)}</span>
							{/if}
							{#if selectedIn === 0 && selectedOut === 0}
								<span class="text-muted-foreground">₹0</span>
							{/if}
						</div>
					</div>

					<div class="rounded-xl border bg-background/50 divide-y overflow-hidden">
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => {
								bulkTagQuery = '';
								bulkView = 'tag';
							}}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon icon="material-symbols:sell-outline-rounded" class="text-base opacity-70" />
							<span class="grow">Tag all</span>
							<Icon icon="material-symbols:chevron-right-rounded" class="text-base opacity-40" />
						</button>
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => runBulkAction('removeTag')}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon
								icon="material-symbols:label-off-outline-rounded"
								class="text-base opacity-70"
							/>
							<span>Remove tag</span>
						</button>
					</div>

					<div class="rounded-xl border bg-background/50 divide-y overflow-hidden">
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => {
								bulkMerchantInput = '';
								bulkView = 'merchant';
							}}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon
								icon="material-symbols:storefront-outline-rounded"
								class="text-base opacity-70"
							/>
							<span class="grow">Edit merchant</span>
							<Icon icon="material-symbols:chevron-right-rounded" class="text-base opacity-40" />
						</button>
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => runBulkAction('removeMerchant')}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon icon="material-symbols:domain-disabled-rounded" class="text-base opacity-70" />
							<span>Remove merchant</span>
						</button>
					</div>

					{#if data.groups.length > 0}
						<div class="rounded-xl border bg-background/50 divide-y overflow-hidden">
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => (bulkView = 'group')}
								class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
							>
								<Icon icon="material-symbols:workspaces-outline" class="text-base opacity-70" />
								<span class="grow">Assign group</span>
								<Icon icon="material-symbols:chevron-right-rounded" class="text-base opacity-40" />
							</button>
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulkAction('removeGroup')}
								class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
							>
								<Icon icon="material-symbols:link-off-rounded" class="text-base opacity-70" />
								<span>Remove from group</span>
							</button>
						</div>
					{/if}

					<div class="rounded-xl border bg-background/50 divide-y overflow-hidden">
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => runBulkAction('exclude')}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon
								icon="material-symbols:visibility-off-outline-rounded"
								class="text-base opacity-70"
							/>
							<span>Exclude from cash flow</span>
						</button>
						<button
							type="button"
							disabled={bulkBusy}
							onclick={() => runBulkAction('include')}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon
								icon="material-symbols:visibility-outline-rounded"
								class="text-base opacity-70"
							/>
							<span>Include in cash flow</span>
						</button>
					</div>

					<div class="rounded-xl border bg-background/50 divide-y overflow-hidden">
						<button
							type="button"
							onclick={() => {
								selectedTrIds = [];
								bulkView = 'menu';
							}}
							class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors text-left"
						>
							<Icon icon="material-symbols:block-rounded" class="text-base opacity-70" />
							<span>Deselect all</span>
						</button>
						<form
							action="?/bulkDelete"
							method="post"
							use:enhance={() => {
								return async ({ update }) => {
									await update();
									selectedTrIds = [];
									bulkView = 'menu';
								};
							}}
						>
							<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
							<button
								type="submit"
								class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-destructive hover:bg-destructive/10 transition-colors text-left"
							>
								<Icon icon="material-symbols:delete-outline-rounded" class="text-base" />
								<span>Delete selected</span>
							</button>
						</form>
					</div>
				{:else if bulkView === 'tag'}
					<div class="flex items-center justify-between gap-2">
						<Button
							variant="outline"
							size="sm"
							class="rounded-full gap-1"
							onclick={() => (bulkView = 'menu')}
						>
							<Icon icon="material-symbols:arrow-back-rounded" class="text-base" />
							Back
						</Button>
						<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Tag all</span>
					</div>
					<div class="relative">
						<Icon
							icon="material-symbols:search-rounded"
							class="text-base opacity-50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
						/>
						<Input
							type="text"
							placeholder="Search tags..."
							class="rounded-xl pl-9 h-9"
							bind:value={bulkTagQuery}
						/>
					</div>
					<div class="rounded-xl border bg-background/50 divide-y max-h-72 overflow-y-auto">
						{#each tags.filter((tag) => tag
								.toLowerCase()
								.includes(bulkTagQuery.trim().toLowerCase())) as tag}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulkAction('tag', tag)}
								class="w-full px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider hover:bg-muted/60 transition-colors flex items-center justify-between"
							>
								<span>{tag}</span>
							</button>
						{/each}
					</div>
				{:else if bulkView === 'merchant'}
					{@const mq = bulkMerchantInput.trim().toLowerCase()}
					{@const filteredMerchants = merchants
						.filter((m) => !mq || m.toLowerCase().includes(mq))
						.slice(0, 15)}
					<div class="flex items-center justify-between gap-2">
						<Button
							variant="outline"
							size="sm"
							class="rounded-full gap-1"
							onclick={() => (bulkView = 'menu')}
						>
							<Icon icon="material-symbols:arrow-back-rounded" class="text-base" />
							Back
						</Button>
						<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
							Edit merchant
						</span>
					</div>
					<form
						onsubmit={(e) => {
							e.preventDefault();
							if (bulkMerchantInput.trim()) runBulkAction('merchant', bulkMerchantInput.trim());
						}}
					>
						<Input
							type="text"
							placeholder="Type merchant & press Enter..."
							class="rounded-xl h-9"
							bind:value={bulkMerchantInput}
						/>
					</form>
					<div class="rounded-xl border bg-background/50 divide-y max-h-72 overflow-y-auto">
						{#if bulkMerchantInput.trim()}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulkAction('merchant', bulkMerchantInput.trim())}
								class="w-full px-3.5 py-2.5 text-left text-xs font-semibold hover:bg-muted/60 transition-colors flex items-center gap-2 text-primary"
							>
								<Icon icon="material-symbols:check-rounded" class="text-base" />
								<span>Set "{bulkMerchantInput.trim()}"</span>
							</button>
						{/if}
						{#each filteredMerchants as m}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulkAction('merchant', m)}
								class="w-full px-3.5 py-2 text-left text-xs hover:bg-muted/60 transition-colors truncate"
							>
								{m}
							</button>
						{/each}
					</div>
				{:else if bulkView === 'group'}
					<div class="flex items-center justify-between gap-2">
						<Button
							variant="outline"
							size="sm"
							class="rounded-full gap-1"
							onclick={() => (bulkView = 'menu')}
						>
							<Icon icon="material-symbols:arrow-back-rounded" class="text-base" />
							Back
						</Button>
						<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
							Assign group
						</span>
					</div>
					<div class="rounded-xl border bg-background/50 divide-y max-h-72 overflow-y-auto">
						{#each data.groups as g}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulkAction('group', String(g.id))}
								class="w-full px-3.5 py-2.5 text-left text-xs font-semibold hover:bg-muted/60 transition-colors flex items-center justify-between"
							>
								<span>{g.name}</span>
								<span class="opacity-50 uppercase text-[10px]">{g.kind}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/snippet}

		{#snippet detailsPanel(t: (typeof data.transactions)[number], panelId: string)}
			{@const acc = data.accounts.find((a) => a.id === t.accountId)}
			<div class="flex flex-col gap-3">
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-semibold uppercase tracking-wider opacity-55">
						Transaction Details
					</span>
					<Button
						variant="outline"
						size="icon-sm"
						class="rounded-xl shrink-0"
						type="button"
						aria-label="Close details"
						onclick={() => (showDetailsId = 0)}
					>
						<Icon icon="material-symbols:close-rounded" class="text-lg" />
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
						value={t.excludeFromCashflow ? 'on' : ''}
					/>

					<div
						class="rounded-xl border bg-background/50 p-4 flex flex-col items-center text-center gap-2"
					>
						<div
							class="font-bold text-2xl tabular-nums {t.amount > 0
								? 'text-emerald-600 dark:text-emerald-400'
								: ''}"
						>
							{t.amount > 0 ? '+' : '-'}₹{formatInr(t.amount)}
						</div>

						<NativeSelect.Root
							id="txn-tag"
							size="sm"
							class="rounded-full uppercase text-[11px] font-semibold tracking-wider max-w-48"
							name="tag"
							value={t.tag ?? ''}
							onchange={(e) => e.currentTarget.form?.requestSubmit()}
						>
							<NativeSelect.Option value="">Untagged</NativeSelect.Option>
							{#each tags as tag}
								<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>

						<div class="w-full border-t pt-2.5 mt-1 flex flex-col gap-1.5 text-xs text-left">
							<div class="flex items-center gap-2 opacity-75">
								<Icon icon="material-symbols:calendar-today-outline-rounded" class="text-sm" />
								<span>
									{t.createdAt.toLocaleString('en-IN', {
										weekday: 'short',
										day: 'numeric',
										month: 'short',
										year: 'numeric',
										hour: 'numeric',
										minute: '2-digit',
										hour12: true
									})}
								</span>
							</div>
							{#if acc}
								<div class="flex items-center gap-2 opacity-75">
									<BankLogo institution={acc.institution} sizeClass="w-3.5 h-3.5" />
									<span>
										{t.amount > 0 ? 'Credited to' : 'Debited from'}
										<span class="font-mono">**{acc.accountNo.slice(-4)}</span>
									</span>
								</div>
							{/if}
						</div>
					</div>

					<div class="rounded-xl border bg-background/50 p-3 flex flex-col gap-2.5">
						<div class="flex flex-col gap-1">
							<Label for="txn-merchant" class="text-xs opacity-70">Merchant / Payee / Payer</Label>
							<Input
								id="txn-merchant"
								type="text"
								list="merchant-options"
								class="h-8 rounded-xl"
								name="merchant"
								value={t.merchant ?? ''}
								placeholder="Add merchant..."
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							/>
						</div>

						<div class="flex flex-col gap-1">
							<Label for="txn-account" class="text-xs opacity-70">Account</Label>
							<NativeSelect.Root
								id="txn-account"
								size="sm"
								class="w-full rounded-xl"
								name="accountId"
								value={t.accountId}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							>
								{#each data.accounts as account}
									<NativeSelect.Option value={account.id}>
										{account.cardName || account.institution} **{account.accountNo.slice(-4)}
									</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						</div>

						{#if data.creditAccounts.length > 0}
							<div class="flex flex-col gap-1">
								<Label for="txn-cc" class="text-xs opacity-70">
									Credit card bill paid (optional)
								</Label>
								<NativeSelect.Root
									id="txn-cc"
									size="sm"
									class="w-full rounded-xl"
									name="linkedAccountId"
									value={t.linkedAccountId ?? ''}
									onchange={(e) => e.currentTarget.form?.requestSubmit()}
								>
									<NativeSelect.Option value="">None</NativeSelect.Option>
									{#each data.creditAccounts as card}
										<NativeSelect.Option value={card.id}>
											{card.cardName || card.institution} **{card.accountNo.slice(-4)}
										</NativeSelect.Option>
									{/each}
								</NativeSelect.Root>
							</div>
						{/if}

						{#if data.groups.length > 0}
							<div class="flex flex-col gap-1">
								<Label for="txn-group" class="text-xs opacity-70">Group / Refund Group</Label>
								<NativeSelect.Root
									id="txn-group"
									size="sm"
									class="w-full rounded-xl"
									name="groupId"
									value={t.groupId ?? ''}
									onchange={(e) => e.currentTarget.form?.requestSubmit()}
								>
									<NativeSelect.Option value="">None</NativeSelect.Option>
									{#each data.groups as g}
										<NativeSelect.Option value={g.id}>{g.name} ({g.kind})</NativeSelect.Option>
									{/each}
								</NativeSelect.Root>
							</div>
						{/if}

						<label class="flex items-center justify-between gap-2 pt-1 cursor-pointer">
							<span class="flex items-center gap-1.5 text-xs opacity-75">
								<Icon icon="material-symbols:visibility-off-outline-rounded" class="text-sm" />
								Exclude from Cash Flow
							</span>
							<Switch
								size="sm"
								checked={t.excludeFromCashflow}
								onCheckedChange={(checked) => {
									const updateForm = document.getElementById(
										`txn-update-${panelId}`
									) as HTMLFormElement | null;
									const hidden = updateForm?.querySelector<HTMLInputElement>(
										'input[name="excludeFromCashflow"]'
									);
									if (hidden) {
										hidden.value = checked ? 'on' : '';
										updateForm?.requestSubmit();
									}
								}}
							/>
						</label>

						<div class="flex flex-col gap-1 border-t pt-2">
							<Label for="txn-notes" class="text-xs opacity-70">Notes</Label>
							<Textarea
								id="txn-notes"
								class="rounded-xl w-full min-h-14 text-xs"
								placeholder="Something about this transaction you would like to recall later?"
								name="notes"
								value={t.notes ?? ''}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							/>
						</div>
					</div>
				</form>

				<!-- Split / Merge Split -->
				<div class="rounded-xl border bg-background/50 p-3 flex flex-col gap-2">
					<div class="flex items-center justify-between">
						<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
							Split Transaction
						</span>
						{#if t.parentTransactionId || parentIds.has(t.id)}
							<form action="?/mergeSplit" method="post" use:enhance>
								<input type="hidden" name="id" value={t.id} />
								<Button
									variant="ghost"
									size="xs"
									class="text-sky-600 dark:text-sky-400"
									type="submit"
								>
									Merge Split
								</Button>
							</form>
						{/if}
					</div>
					<form action="?/split" method="post" use:enhance class="flex flex-col gap-2">
						<input type="hidden" name="id" value={t.id} />
						<div class="flex gap-1.5">
							<Input
								type="number"
								step="0.01"
								name="splitAmount"
								bind:value={splitAmount}
								placeholder="Split ₹"
								class="h-8 text-xs rounded-xl w-24"
								required
							/>
							<NativeSelect.Root
								name="splitTag"
								bind:value={splitTag}
								size="sm"
								class="rounded-xl grow"
							>
								<NativeSelect.Option value="">Same tag</NativeSelect.Option>
								{#each tags as tag}
									<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						</div>
						<div class="flex gap-1.5">
							<Input
								type="text"
								name="splitNotes"
								bind:value={splitNotes}
								placeholder="Split note (optional)"
								class="h-8 text-xs rounded-xl grow"
							/>
							<Button variant="outline" size="sm" class="rounded-xl" type="submit">Split</Button>
						</div>
					</form>
				</div>

				<form action="?/delete" method="post" use:enhance>
					<input type="hidden" name="id" value={t.id} />
					<Button
						variant="ghost"
						size="sm"
						class="w-full rounded-xl text-destructive hover:text-destructive hover:bg-destructive/10"
						type="submit"
					>
						<Icon icon="material-symbols:delete-outline-rounded" />
						Delete transaction
					</Button>
				</form>
			</div>
		{/snippet}

		<!-- Desktop sticky side panel -->
		{#if selectedTrIds.length}
			<div
				class="hidden lg:flex bg-card flex-col gap-2 w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] max-h-[calc(100vh-92px)] overflow-y-auto shrink-0"
				in:fly={{ y: 24, duration: 150 }}
			>
				{@render bulkPanel()}
			</div>
			<!-- Mobile bottom sheet -->
			<div
				class="lg:hidden fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
				role="presentation"
				onclick={(e) => {
					if (e.target === e.currentTarget) selectedTrIds = [];
				}}
			>
				<div
					class="bg-card border-t sm:border rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md max-h-[88dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-5 shadow-2xl"
				>
					<div
						class="sm:hidden mx-auto -mt-2 mb-2.5 h-1.5 w-10 rounded-full bg-muted-foreground/25"
					></div>
					{@render bulkPanel()}
				</div>
			</div>
		{:else}
			{#each data.transactions.filter((t) => t.id === showDetailsId) as t (t.id)}
				<div
					class="hidden lg:flex bg-card flex-col w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] max-h-[calc(100vh-92px)] overflow-y-auto shrink-0"
					in:fly={{ y: 24, duration: 150 }}
				>
					{@render detailsPanel(t, 'desktop')}
				</div>
				<div
					class="lg:hidden fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
					role="presentation"
					onclick={(e) => {
						if (e.target === e.currentTarget) showDetailsId = 0;
					}}
				>
					<div
						class="bg-card border-t sm:border rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md max-h-[88dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-5 shadow-2xl"
					>
						<div
							class="sm:hidden mx-auto -mt-2 mb-2.5 h-1.5 w-10 rounded-full bg-muted-foreground/25"
						></div>
						{@render detailsPanel(t, 'mobile')}
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>

<datalist id="merchant-options">
	{#each merchants as merchant}
		<option value={merchant}></option>
	{/each}
</datalist>

<!-- Add Manual Transaction Modal -->
<Dialog.Root bind:open={addModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add Manual Transaction</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/add"
			method="post"
			use:enhance={({ formElement, formData }) => {
				const rawDate = formData.get('date')?.toString();
				if (rawDate) formData.set('date', new Date(rawDate).toISOString());
				return async ({ update, result }) => {
					await update();
					if (result.type === 'success') {
						formElement.reset();
						addModalKind = 'expense';
						addModalOpen = false;
					}
				};
			}}
		>
			<input type="hidden" name="kind" value={addModalKind} />
			<div class="grid grid-cols-2 gap-2 bg-muted p-1 rounded-xl">
				<Button
					type="button"
					variant={addModalKind === 'expense' ? 'default' : 'ghost'}
					size="sm"
					class="rounded-lg"
					onclick={() => (addModalKind = 'expense')}
				>
					Expense (-)
				</Button>
				<Button
					type="button"
					variant={addModalKind === 'income' ? 'default' : 'ghost'}
					size="sm"
					class="rounded-lg"
					onclick={() => (addModalKind = 'income')}
				>
					Income (+)
				</Button>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1">
					<Label for="add-txn-amt" class="text-xs">Amount (₹)</Label>
					<Input
						id="add-txn-amt"
						type="number"
						step="0.01"
						min="0.01"
						name="amount"
						placeholder="0.00"
						class="rounded-xl"
						required
					/>
				</div>
				<div class="flex flex-col gap-1">
					<Label for="add-txn-date" class="text-xs">Date & Time</Label>
					<Input
						id="add-txn-date"
						type="datetime-local"
						name="date"
						value={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
							.toISOString()
							.slice(0, 16)}
						class="text-xs rounded-xl"
					/>
				</div>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="add-txn-acc" class="text-xs">Account</Label>
				<NativeSelect.Root id="add-txn-acc" name="accountId" class="w-full rounded-xl" required>
					{#each data.accounts as acc}
						<NativeSelect.Option value={acc.id}>
							{acc.cardName || acc.institution}{acc.type === 'savings' || acc.type === 'credit'
								? ` **${acc.accountNo.slice(-4)}`
								: ''}
						</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1">
					<Label for="add-txn-merchant" class="text-xs">Merchant / Payee</Label>
					<Input
						id="add-txn-merchant"
						type="text"
						name="merchant"
						list="merchant-options"
						placeholder="e.g. Swiggy"
						class="rounded-xl"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<Label for="add-txn-tag" class="text-xs">Tag</Label>
					<NativeSelect.Root id="add-txn-tag" name="tag" class="w-full rounded-xl">
						<NativeSelect.Option value="">Auto-detect</NativeSelect.Option>
						{#each tags as tag}
							<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</div>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="add-txn-notes" class="text-xs">Notes (optional)</Label>
				<Textarea
					id="add-txn-notes"
					name="notes"
					rows={2}
					placeholder="Add any details..."
					class="rounded-xl"
				/>
			</div>

			<Button class="mt-1 rounded-xl" type="submit">Save Transaction</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Groups & Refund Groups Modal -->
<Dialog.Root bind:open={groupsModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Transaction & Refund Groups</Dialog.Title>
			<Dialog.Description class="text-xs">
				Group trip expenses or track purchases alongside their refunds to see net spend.
			</Dialog.Description>
		</Dialog.Header>

		<form action="?/createGroup" method="post" use:enhance class="flex flex-col sm:flex-row gap-2">
			<Input
				type="text"
				name="name"
				placeholder="e.g. Goa Trip or Amazon Return"
				class="h-9 rounded-xl grow"
				required
			/>
			<div class="flex gap-2">
				<NativeSelect.Root name="kind" class="rounded-xl grow sm:grow-0">
					<NativeSelect.Option value="group">Group</NativeSelect.Option>
					<NativeSelect.Option value="refund">Refund</NativeSelect.Option>
				</NativeSelect.Root>
				<Button size="default" class="rounded-xl" type="submit">Create</Button>
			</div>
		</form>

		{#if data.groups.length === 0}
			<p class="text-sm opacity-60">No groups created yet.</p>
		{:else}
			<div class="divide-y border rounded-xl">
				{#each data.groups as g}
					<div class="p-3 flex items-center justify-between gap-2 text-sm">
						<div>
							<div class="font-medium">{g.name}</div>
							<div class="text-xs opacity-60">
								{g.kind === 'refund' ? 'Refund Group' : 'Group'} · {g.count} txn(s) · Net ₹{g.netSpend.toLocaleString(
									'en-IN'
								)}
							</div>
						</div>
						<form action="?/deleteGroup" method="post" use:enhance>
							<input type="hidden" name="id" value={g.id} />
							<Button variant="ghost" size="xs" class="text-destructive" type="submit">
								Delete
							</Button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Filter Modal -->
<Dialog.Root bind:open={filtersOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Filter transactions</Dialog.Title>
		</Dialog.Header>

		<div class="flex flex-col gap-4">
			<!-- Source / Accounts -->
			<div class="flex flex-col gap-2">
				<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Source</span>
				<div class="flex flex-wrap gap-1.5">
					<button
						type="button"
						onclick={() => (params.accountId = '')}
						class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors {params.accountId ===
						''
							? 'bg-primary text-primary-foreground border-primary'
							: 'bg-card hover:bg-muted'}"
					>
						All accounts
					</button>
					{#each data.accounts as acc}
						{@const activeAcc = params.accountId === String(acc.id)}
						<button
							type="button"
							onclick={() => (params.accountId = activeAcc ? '' : String(acc.id))}
							class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors {activeAcc
								? 'bg-primary text-primary-foreground border-primary'
								: 'bg-card hover:bg-muted'}"
						>
							<BankLogo institution={acc.institution} sizeClass="w-4 h-4" />
							<span class="font-mono">
								{acc.type === 'savings' || acc.type === 'credit'
									? `**${acc.accountNo.slice(-4)}`
									: acc.cardName || acc.institution}
							</span>
						</button>
					{/each}
				</div>
			</div>

			<!-- Transaction Type -->
			<div class="flex flex-col gap-2">
				<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
					Transaction type
				</span>
				<div class="grid grid-cols-3 gap-1 bg-muted p-1 rounded-xl">
					{#each [{ value: 'income', label: 'Incoming' }, { value: 'expense', label: 'Outgoing' }, { value: 'all', label: 'Both' }] as opt}
						<button
							type="button"
							onclick={() => (params.filterTransactionType = opt.value)}
							class="py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors {params.filterTransactionType ===
							opt.value
								? 'bg-card text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Sort & Time range -->
			<div class="grid grid-cols-2 gap-2.5">
				<div class="flex flex-col gap-1">
					<Label for="m-filter-sort" class="text-xs opacity-70">Sort by</Label>
					<NativeSelect.Root
						id="m-filter-sort"
						size="sm"
						class="w-full rounded-xl"
						bind:value={params.sortBy}
					>
						<NativeSelect.Option value="desc">Newest first</NativeSelect.Option>
						<NativeSelect.Option value="asc">Oldest first</NativeSelect.Option>
						<NativeSelect.Option value="amount_desc">High to Low</NativeSelect.Option>
						<NativeSelect.Option value="amount_asc">Low to High</NativeSelect.Option>
					</NativeSelect.Root>
				</div>
				<div class="flex flex-col gap-1">
					<Label for="m-filter-time" class="text-xs opacity-70">Time range</Label>
					<NativeSelect.Root
						id="m-filter-time"
						size="sm"
						class="w-full rounded-xl"
						bind:value={params.timeRange}
					>
						<NativeSelect.Option value="all">All time</NativeSelect.Option>
						<NativeSelect.Option value="this_month">This month</NativeSelect.Option>
						<NativeSelect.Option value="last_month">Last month</NativeSelect.Option>
						<NativeSelect.Option value="last_30">Last 30 days</NativeSelect.Option>
					</NativeSelect.Root>
				</div>
			</div>

			<!-- Tag & Group -->
			<div class="grid {data.groups.length > 0 ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5">
				<div class="flex flex-col gap-1">
					<Label for="m-filter-tag" class="text-xs opacity-70">Tag</Label>
					<NativeSelect.Root
						id="m-filter-tag"
						size="sm"
						class="w-full rounded-xl"
						bind:value={params.tag}
					>
						<NativeSelect.Option value="">All tags</NativeSelect.Option>
						{#each tags as tag}
							<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</div>
				{#if data.groups.length > 0}
					<div class="flex flex-col gap-1">
						<Label for="m-filter-group" class="text-xs opacity-70">Group</Label>
						<NativeSelect.Root
							id="m-filter-group"
							size="sm"
							class="w-full rounded-xl"
							bind:value={params.groupId}
						>
							<NativeSelect.Option value="">All groups</NativeSelect.Option>
							{#each data.groups as g}
								<NativeSelect.Option value={String(g.id)}>{g.name}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>
				{/if}
			</div>

			<!-- Quick toggles -->
			<div class="flex flex-col gap-2">
				<span class="text-xs font-semibold uppercase tracking-wider opacity-60">Quick filters</span>
				<div class="flex flex-wrap gap-1.5">
					<Button
						variant={params.untagged === '1' ? 'default' : 'outline'}
						size="sm"
						class="rounded-full"
						onclick={() => (params.untagged = params.untagged === '1' ? '' : '1')}
					>
						Untagged
						<Badge variant="secondary" class="text-[10px] px-1.5 h-4">{data.untaggedCount}</Badge>
					</Button>
					<Button
						variant={params.noMerchant === '1' ? 'default' : 'outline'}
						size="sm"
						class="rounded-full"
						onclick={() => (params.noMerchant = params.noMerchant === '1' ? '' : '1')}
					>
						No Merchant
						<Badge variant="secondary" class="text-[10px] px-1.5 h-4">{data.noMerchantCount}</Badge>
					</Button>
					<Button
						variant={excludedOnly ? 'default' : 'outline'}
						size="sm"
						class="rounded-full"
						onclick={() => (excludedOnly = !excludedOnly)}
					>
						<Icon icon="material-symbols:visibility-off-outline-rounded" class="text-sm" />
						Excluded
					</Button>
				</div>
			</div>

			<div class="flex gap-2 pt-2 border-t">
				<Button
					variant="outline"
					class="rounded-xl flex-1"
					disabled={!hasActiveFilters}
					onclick={() => {
						resetFilters();
						filtersOpen = false;
					}}
				>
					Reset
				</Button>
				<Button class="rounded-xl flex-2" onclick={() => (filtersOpen = false)}>
					Show {visibleTransactions.length} transactions
				</Button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
