<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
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
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { fly } from 'svelte/transition';
	import { queryParameters, ssp } from 'sveltekit-search-params';
	import { merchants, tags } from '../store';
	import ImportModal from './ImportModal.svelte';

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
	let importModalOpen = $state(false);
	let groupsModalOpen = $state(false);
	let mobileFiltersOpen = $state(false);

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
	<!-- Mobile compact action bar -->
	<div class="flex sm:hidden flex-wrap items-center gap-1.5">
		<Button size="sm" class="rounded-xl shrink-0" onclick={() => (addModalOpen = true)}>
			<Icon icon="material-symbols:add-rounded" class="text-base" />
			Add
		</Button>
		{#if data.untaggedCount > 0}
			<form action="?/autoTag" method="post" use:enhance class="shrink-0">
				<Button variant="outline" size="sm" class="bg-card rounded-xl" type="submit">
					<Icon icon="material-symbols:auto-fix-high" class="text-base" />
					Auto-tag ({data.untaggedCount})
				</Button>
			</form>
		{/if}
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
			class="bg-card rounded-xl shrink-0"
			onclick={() => (importModalOpen = true)}
		>
			<Icon icon="material-symbols:upload" class="text-base" />
			Import
		</Button>
		<Button variant="outline" size="sm" class="bg-card rounded-xl shrink-0" onclick={exportCsv}>
			<Icon icon="material-symbols:download" class="text-base" />
			Export
		</Button>
	</div>

	<!-- Desktop action bar -->
	<div class="hidden sm:flex flex-wrap gap-3 justify-between items-center">
		<Button
			size="default"
			class="h-10 px-4 rounded-xl shadow-sm"
			onclick={() => (addModalOpen = true)}
		>
			<Icon icon="material-symbols:add-rounded" class="text-lg" />
			Add Transaction
		</Button>

		<div class="flex flex-wrap gap-2">
			{#if data.untaggedCount > 0}
				<form action="?/autoTag" method="post" use:enhance>
					<Button
						variant="outline"
						size="default"
						class="h-10 px-4 bg-card rounded-xl shadow-sm"
						type="submit"
					>
						<Icon icon="material-symbols:auto-fix-high" class="text-base" />
						Auto-tag ({data.untaggedCount})
					</Button>
				</form>
			{/if}
			<Button
				variant="outline"
				size="default"
				class="h-10 px-4 bg-card rounded-xl shadow-sm"
				onclick={() => (groupsModalOpen = true)}
			>
				<Icon icon="material-symbols:workspaces-outline" class="text-base" />
				Groups ({data.groups.length})
			</Button>
			<Button
				variant="outline"
				size="default"
				class="h-10 px-4 bg-card rounded-xl shadow-sm"
				onclick={() => (importModalOpen = true)}
			>
				<Icon icon="material-symbols:upload" class="mr-1" /> Import CSV
			</Button>
		</div>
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
			<!-- Search + Mobile filter trigger / Desktop filter toolbar -->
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
						class="sm:hidden rounded-xl shrink-0 relative"
						aria-label="Filter transactions"
						onclick={() => (mobileFiltersOpen = true)}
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
					<div class="flex sm:hidden items-center justify-between text-xs px-1">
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

				<div class="hidden sm:flex flex-wrap gap-1.5 items-center">
					<NativeSelect.Root size="sm" class="rounded-xl" bind:value={params.sortBy}>
						<NativeSelect.Option value="desc">Newest first</NativeSelect.Option>
						<NativeSelect.Option value="asc">Oldest first</NativeSelect.Option>
						<NativeSelect.Option value="amount_desc">Amount: High to Low</NativeSelect.Option>
						<NativeSelect.Option value="amount_asc">Amount: Low to High</NativeSelect.Option>
					</NativeSelect.Root>

					<NativeSelect.Root size="sm" class="rounded-xl" bind:value={params.timeRange}>
						<NativeSelect.Option value="all">All time</NativeSelect.Option>
						<NativeSelect.Option value="this_month">This month</NativeSelect.Option>
						<NativeSelect.Option value="last_month">Last month</NativeSelect.Option>
						<NativeSelect.Option value="last_30">Last 30 days</NativeSelect.Option>
					</NativeSelect.Root>

					<NativeSelect.Root size="sm" class="rounded-xl max-w-44" bind:value={params.accountId}>
						<NativeSelect.Option value="">All accounts</NativeSelect.Option>
						{#each data.accounts as acc}
							<NativeSelect.Option value={String(acc.id)}>
								{acc.nickname || acc.institution} **{acc.accountNo.slice(-4)}
							</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>

					<NativeSelect.Root size="sm" class="rounded-xl max-w-36" bind:value={params.tag}>
						<NativeSelect.Option value="">All tags</NativeSelect.Option>
						{#each tags as tag}
							<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>

					{#if data.groups.length > 0}
						<NativeSelect.Root size="sm" class="rounded-xl max-w-36" bind:value={params.groupId}>
							<NativeSelect.Option value="">All groups</NativeSelect.Option>
							{#each data.groups as g}
								<NativeSelect.Option value={String(g.id)}>{g.name}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					{/if}

					<div class="inline-flex items-center border rounded-xl bg-card p-0.5">
						{#each [{ icon: 'material-symbols:arrow-circle-down-outline-rounded', type: 'income', tooltip: 'Incoming' }, { icon: 'material-symbols:arrow-circle-up-outline-rounded', type: 'expense', tooltip: 'Outgoing' }] as tab}
							{@const activeTab = params.filterTransactionType === tab.type}
							<Tooltip.Root>
								<Tooltip.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											variant={activeTab ? 'secondary' : 'ghost'}
											size="icon-sm"
											class="rounded-lg"
											aria-label={tab.tooltip}
											aria-pressed={activeTab}
											onclick={() => (params.filterTransactionType = activeTab ? 'all' : tab.type)}
										>
											<Icon icon={tab.icon} class="text-lg" />
										</Button>
									{/snippet}
								</Tooltip.Trigger>
								<Tooltip.Content>{tab.tooltip}</Tooltip.Content>
							</Tooltip.Root>
						{/each}
						<Tooltip.Root>
							<Tooltip.Trigger>
								{#snippet child({ props })}
									<Button
										{...props}
										variant={excludedOnly ? 'secondary' : 'ghost'}
										size="icon-sm"
										class="rounded-lg"
										aria-label="Excluded from cash flow"
										aria-pressed={excludedOnly}
										onclick={() => (excludedOnly = !excludedOnly)}
									>
										<Icon
											icon="material-symbols:visibility-off-outline-rounded"
											class="text-base"
										/>
									</Button>
								{/snippet}
							</Tooltip.Trigger>
							<Tooltip.Content>Excluded from cash flow</Tooltip.Content>
						</Tooltip.Root>
					</div>

					<Button
						variant={params.untagged === '1' ? 'default' : 'outline'}
						size="sm"
						class="rounded-xl"
						onclick={() => (params.untagged = params.untagged === '1' ? '' : '1')}
					>
						Untagged
						<Badge variant="secondary" class="text-[10px] px-1.5 h-4">{data.untaggedCount}</Badge>
					</Button>

					<Button
						variant={params.noMerchant === '1' ? 'default' : 'outline'}
						size="sm"
						class="rounded-xl"
						onclick={() => (params.noMerchant = params.noMerchant === '1' ? '' : '1')}
					>
						No Merchant
						<Badge variant="secondary" class="text-[10px] px-1.5 h-4">{data.noMerchantCount}</Badge>
					</Button>

					<div class="ml-auto flex gap-1.5">
						<Button
							variant="ghost"
							size="sm"
							class="rounded-xl"
							disabled={!hasActiveFilters}
							onclick={resetFilters}
						>
							Reset filters
						</Button>
						<Button variant="outline" size="sm" class="rounded-xl" onclick={exportCsv}>
							<Icon icon="material-symbols:download" />
							Export
						</Button>
					</div>
				</div>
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
			<div class="flex flex-col gap-2.5">
				<div class="flex items-center justify-between gap-2">
					<Badge class="px-3 py-1 text-xs">{selectedTrIds.length} selected</Badge>
					<Button
						variant="ghost"
						size="icon-sm"
						class="rounded-xl"
						onclick={() => (selectedTrIds = [])}
						aria-label="Deselect all"
					>
						<Icon icon="material-symbols:close-rounded" class="text-lg" />
					</Button>
				</div>
				<div class="flex gap-3 text-sm font-medium tabular-nums">
					<span class="text-emerald-600 dark:text-emerald-400">
						+₹{formatInr(
							data.transactions
								.filter((t) => selectedTrIds.includes(t.id) && t.amount > 0)
								.reduce((a, b) => a + b.amount, 0)
						)}
					</span>
					<span class="opacity-80">
						-₹{formatInr(
							data.transactions
								.filter((t) => selectedTrIds.includes(t.id) && t.amount < 0)
								.reduce((a, b) => a + b.amount, 0)
						)}
					</span>
				</div>

				<form action="?/bulkUpdate" method="post" use:enhance class="flex gap-1.5">
					<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
					<input type="hidden" name="actionType" value="tag" />
					<NativeSelect.Root name="value" size="sm" class="rounded-xl grow" required>
						<NativeSelect.Option value="" disabled selected>Set tag...</NativeSelect.Option>
						{#each tags as t}
							<NativeSelect.Option value={t}>{t}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
					<Button size="sm" class="rounded-xl" type="submit">Apply</Button>
				</form>

				<form action="?/bulkUpdate" method="post" use:enhance class="flex gap-1.5">
					<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
					<input type="hidden" name="actionType" value="merchant" />
					<Input
						type="text"
						name="value"
						list="merchant-options"
						placeholder="Set merchant..."
						class="h-8 rounded-xl grow"
						required
					/>
					<Button size="sm" class="rounded-xl" type="submit">Apply</Button>
				</form>

				{#if data.groups.length > 0}
					<form action="?/bulkUpdate" method="post" use:enhance class="flex gap-1.5">
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="group" />
						<NativeSelect.Root name="value" size="sm" class="rounded-xl grow" required>
							<NativeSelect.Option value="" disabled selected>Assign group...</NativeSelect.Option>
							{#each data.groups as g}
								<NativeSelect.Option value={g.id}>{g.name}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
						<Button size="sm" class="rounded-xl" type="submit">Apply</Button>
					</form>
				{/if}

				<div class="grid grid-cols-2 gap-1.5 mt-1">
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="removeTag" />
						<Button variant="secondary" size="xs" class="w-full rounded-lg" type="submit">
							Clear Tags
						</Button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="removeMerchant" />
						<Button variant="secondary" size="xs" class="w-full rounded-lg" type="submit">
							Clear Merchant
						</Button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="exclude" />
						<Button variant="secondary" size="xs" class="w-full rounded-lg" type="submit">
							Exclude Cashflow
						</Button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="include" />
						<Button variant="secondary" size="xs" class="w-full rounded-lg" type="submit">
							Include Cashflow
						</Button>
					</form>
				</div>

				<form
					action="?/bulkDelete"
					method="post"
					use:enhance={() => {
						return async ({ update }) => {
							await update();
							selectedTrIds = [];
						};
					}}
				>
					<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
					<Button variant="destructive" size="sm" class="w-full rounded-xl mt-1" type="submit">
						Delete Selected
					</Button>
				</form>
			</div>
		{/snippet}

		{#snippet detailsPanel(t: (typeof data.transactions)[number])}
			{@const acc = data.accounts.find((a) => a.id === t.accountId)}
			<div class="flex flex-col gap-3">
				<div class="flex items-start justify-between gap-2">
					<div>
						<div
							class="font-bold text-2xl tabular-nums {t.amount > 0
								? 'text-emerald-600 dark:text-emerald-400'
								: ''}"
						>
							{t.amount > 0 ? '+' : '-'}₹{formatInr(t.amount)}
						</div>
						<div class="flex flex-wrap items-center gap-1.5 text-xs opacity-65 mt-1">
							{#if acc}
								<BankLogo institution={acc.institution} sizeClass="w-4 h-4" />
								<span class="font-mono">**{acc.accountNo.slice(-4)}</span>
								<span>·</span>
							{/if}
							<span>
								{t.createdAt.toLocaleString('en-IN', {
									weekday: 'short',
									day: 'numeric',
									month: 'short',
									year: 'numeric'
								})}
							</span>
						</div>
					</div>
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
					class="flex flex-col gap-2.5 border-t pt-3"
					action="?/update"
					method="post"
					use:enhance
				>
					<input type="hidden" name="id" value={t.id} />

					<div class="flex flex-col gap-1">
						<Label for="txn-tag" class="text-xs opacity-75">Tag</Label>
						<NativeSelect.Root
							id="txn-tag"
							size="sm"
							class="w-full rounded-xl"
							name="tag"
							value={t.tag ?? ''}
						>
							<NativeSelect.Option value="">Untagged</NativeSelect.Option>
							{#each tags as tag}
								<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>

					<div class="flex flex-col gap-1">
						<Label for="txn-account" class="text-xs opacity-75">Account</Label>
						<NativeSelect.Root
							id="txn-account"
							size="sm"
							class="w-full rounded-xl"
							name="accountId"
							value={t.accountId}
						>
							{#each data.accounts as account}
								<NativeSelect.Option value={account.id}>
									{account.nickname || account.institution} **{account.accountNo.slice(-4)}
								</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>

					{#if data.creditAccounts.length > 0}
						<div class="flex flex-col gap-1">
							<Label for="txn-cc" class="text-xs opacity-75">
								Credit card bill paid (optional)
							</Label>
							<NativeSelect.Root
								id="txn-cc"
								size="sm"
								class="w-full rounded-xl"
								name="linkedAccountId"
								value={t.linkedAccountId ?? ''}
							>
								<NativeSelect.Option value="">None</NativeSelect.Option>
								{#each data.creditAccounts as card}
									<NativeSelect.Option value={card.id}>
										{card.nickname || card.cardName || card.institution} **{card.accountNo.slice(
											-4
										)}
									</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						</div>
					{/if}

					<div class="flex flex-col gap-1">
						<Label for="txn-merchant" class="text-xs opacity-75">Merchant/Payee/Payer</Label>
						<Input
							id="txn-merchant"
							type="text"
							list="merchant-options"
							class="h-8 rounded-xl"
							name="merchant"
							value={t.merchant ?? ''}
						/>
					</div>

					{#if data.groups.length > 0}
						<div class="flex flex-col gap-1">
							<Label for="txn-group" class="text-xs opacity-75">Group / Refund Group</Label>
							<NativeSelect.Root
								id="txn-group"
								size="sm"
								class="w-full rounded-xl"
								name="groupId"
								value={t.groupId ?? ''}
							>
								<NativeSelect.Option value="">None</NativeSelect.Option>
								{#each data.groups as g}
									<NativeSelect.Option value={g.id}>{g.name} ({g.kind})</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						</div>
					{/if}

					<div class="flex flex-col gap-1">
						<Label for="txn-notes" class="text-xs opacity-75">Notes</Label>
						<Textarea
							id="txn-notes"
							class="rounded-xl w-full min-h-14 text-xs"
							placeholder="Notes"
							name="notes"
							value={t.notes ?? ''}
						/>
					</div>

					<label class="flex items-center justify-between gap-2 py-1 cursor-pointer">
						<span class="text-xs opacity-75"> Exclude from Cash Flow </span>
						<Switch size="sm" name="excludeFromCashflow" checked={t.excludeFromCashflow} />
					</label>

					<div class="flex gap-2">
						<Button size="sm" class="rounded-xl grow" type="submit">Update</Button>
						<Button
							variant="destructive"
							size="icon-sm"
							class="rounded-xl"
							type="submit"
							formaction="?/delete"
							aria-label="Delete transaction"
						>
							<Icon icon="material-symbols:delete-outline-rounded" />
						</Button>
					</div>
				</form>

				<!-- Split / Merge Split -->
				<div class="border-t pt-3 flex flex-col gap-2">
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
					{@render detailsPanel(t)}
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
						{@render detailsPanel(t)}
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
							{acc.nickname || acc.cardName || acc.institution}{acc.type === 'savings' ||
							acc.type === 'credit'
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

<ImportModal accounts={data.accounts} bind:open={importModalOpen} />

<!-- Mobile Filter Modal (Fold-inspired) -->
<Dialog.Root bind:open={mobileFiltersOpen}>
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
									: acc.nickname || acc.institution}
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
						mobileFiltersOpen = false;
					}}
				>
					Reset
				</Button>
				<Button class="rounded-xl flex-2" onclick={() => (mobileFiltersOpen = false)}>
					Show {visibleTransactions.length} transactions
				</Button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
