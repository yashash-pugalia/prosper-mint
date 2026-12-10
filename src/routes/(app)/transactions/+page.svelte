<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import BankLogo from '#lib/components/BankLogo.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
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
	let showRecurring = $state(false);
	let splitAmount = $state('');
	let splitTag = $state('');
	let splitNotes = $state('');

	let addModalOpen = $state(false);
	let importModalOpen = $state(false);
	let groupsModalOpen = $state(false);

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

	function toggleSelectedTxn(id: number) {
		selectedTrIds = selectedTrIds.includes(id)
			? selectedTrIds.filter((i) => i !== id)
			: [...selectedTrIds, id];
	}

	const hasActiveFilters = $derived(
		Boolean(search.trim()) ||
			params.filterTransactionType !== 'all' ||
			params.sortBy !== 'desc' ||
			params.timeRange !== 'all' ||
			Boolean(params.accountId) ||
			Boolean(params.tag) ||
			Boolean(params.groupId) ||
			params.untagged === '1' ||
			params.noMerchant === '1'
	);

	function resetFilters() {
		search = '';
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
		}
	});
</script>

<div class="flex flex-col gap-4 py-2">
	<div class="flex flex-wrap gap-3 justify-between items-center">
		<Button
			size="sm"
			class="sm:h-10 sm:px-4 rounded-xl shadow-sm"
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
						size="sm"
						class="sm:h-10 sm:px-4 bg-card rounded-xl shadow-sm"
						type="submit"
					>
						<Icon icon="material-symbols:auto-fix-high" class="text-base" />
						Auto-tag ({data.untaggedCount})
					</Button>
				</form>
			{/if}
			<Button
				variant="outline"
				size="sm"
				class="sm:h-10 sm:px-4 bg-card rounded-xl shadow-sm"
				onclick={() => (groupsModalOpen = true)}
			>
				<Icon icon="material-symbols:workspaces-outline" class="text-base" />
				Groups ({data.groups.length})
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="sm:h-10 sm:px-4 bg-card rounded-xl shadow-sm"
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

	<div class="flex gap-4 w-full items-start">
		<div
			class="bg-card flex flex-col w-full p-4 gap-3 border rounded-2xl shadow-sm overflow-x-auto"
		>
			<!-- Search + Fold-style filter toolbar -->
			<div class="flex flex-col gap-2.5">
				<Input
					class="rounded-xl w-full"
					type="text"
					placeholder="Search transactions by merchant, tag, bank, or notes..."
					bind:value={search}
				/>

				<div class="flex flex-wrap gap-2 items-center">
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

					<NativeSelect.Root size="sm" class="rounded-xl" bind:value={params.accountId}>
						<NativeSelect.Option value="">All accounts</NativeSelect.Option>
						{#each data.accounts as acc}
							<NativeSelect.Option value={String(acc.id)}>
								{acc.nickname || acc.institution} **{acc.accountNo.slice(-4)}
							</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>

					<NativeSelect.Root size="sm" class="rounded-xl" bind:value={params.tag}>
						<NativeSelect.Option value="">All tags</NativeSelect.Option>
						{#each tags as tag}
							<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>

					{#if data.groups.length > 0}
						<NativeSelect.Root size="sm" class="rounded-xl" bind:value={params.groupId}>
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

					<div class="ml-auto flex gap-2">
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
						<div class="flex flex-wrap items-center justify-between gap-2 px-2 pb-2">
							<h3 class="font-semibold text-sm">{group.label}</h3>
							<div class="flex gap-3 text-xs opacity-70 tabular-nums">
								<span>{group.items.length} transaction(s)</span>
								<span>
									{groupOut.toLocaleString('en-IN', {
										style: 'currency',
										currency: 'INR'
									})}
								</span>
								<span class="text-emerald-600 dark:text-emerald-400">
									+{groupIn.toLocaleString('en-IN', {
										style: 'currency',
										currency: 'INR',
										signDisplay: 'never'
									})}
								</span>
							</div>
						</div>

						<Table.Root>
							<Table.Header class="sr-only">
								<Table.Row>
									<Table.Head>Select</Table.Head>
									<Table.Head>Date</Table.Head>
									<Table.Head>Amount</Table.Head>
									<Table.Head>Merchant/Payee/Payer</Table.Head>
									<Table.Head>Tag</Table.Head>
									<Table.Head>Account</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each group.items as t (t.id)}
									{@const acc = data.accounts.find((a) => a.id === t.accountId)}
									{@const grp = t.groupId ? data.groups.find((g) => g.id === t.groupId) : null}
									<Table.Row
										class="cursor-pointer {t.excludeFromCashflow
											? 'opacity-60'
											: ''} {showDetailsId === t.id ? 'bg-muted' : ''}"
										onclick={() => {
											if (selectedTrIds.length) toggleSelectedTxn(t.id);
											else {
												showDetailsId = showDetailsId === t.id ? 0 : t.id;
												splitAmount = '';
												splitTag = t.tag ?? '';
												splitNotes = '';
											}
										}}
									>
										<Table.Cell class="w-10" onclick={(e) => e.stopPropagation()}>
											<Checkbox
												checked={selectedTrIds.includes(t.id)}
												onCheckedChange={() => toggleSelectedTxn(t.id)}
											/>
										</Table.Cell>
										<Table.Cell>
											<p class="text-sm font-medium">
												{t.createdAt.toLocaleString('default', {
													month: 'short',
													day: 'numeric',
													year: 'numeric'
												})}
											</p>
											<p class="text-xs font-light whitespace-nowrap opacity-70">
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
											{t.amount > 0 ? '+' : '-'}
											{t.amount.toLocaleString('en-IN', {
												style: 'currency',
												currency: 'INR',
												signDisplay: 'never'
											})}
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
												{#if t.excludeFromCashflow}
													<Badge
														variant="outline"
														class="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400"
													>
														Transfer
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
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				{/each}
			{/if}
		</div>

		<!-- Bulk Actions (persisted to Postgres) -->
		{#if selectedTrIds.length}
			<div
				class="bg-card flex flex-col gap-2 w-80 sm:w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] h-max shrink-0"
				in:fly={{ y: 32 }}
			>
				<Badge class="mx-auto px-3 py-1 text-xs">{selectedTrIds.length} selected</Badge>
				<div class="flex gap-2 text-sm font-light mx-auto tabular-nums">
					<span class="text-emerald-600 dark:text-emerald-400">
						+ {data.transactions
							.filter((t) => selectedTrIds.includes(t.id) && t.amount > 0)
							.reduce((a, b) => a + b.amount, 0)
							.toLocaleString('en-IN', {
								style: 'currency',
								currency: 'INR',
								signDisplay: 'never'
							})}
					</span>
					<span>
						- {data.transactions
							.filter((t) => selectedTrIds.includes(t.id) && t.amount < 0)
							.reduce((a, b) => a + b.amount, 0)
							.toLocaleString('en-IN', {
								style: 'currency',
								currency: 'INR',
								signDisplay: 'never'
							})}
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

				<Button variant="ghost" size="sm" class="rounded-xl" onclick={() => (selectedTrIds = [])}>
					Deselect All
				</Button>
			</div>
		{:else}
			{#each data.transactions.filter((t) => t.id === showDetailsId) as t}
				{#key showDetailsId}
					<div
						class="bg-card flex flex-col gap-3 w-80 sm:w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] h-max shrink-0"
						in:fly={{ y: 32 }}
					>
						<form class="flex flex-col gap-2.5" action="?/update" method="post" use:enhance>
							<input type="hidden" name="id" value={t.id} />

							<div class="flex items-center justify-between gap-2">
								<p class="font-semibold text-2xl tabular-nums">
									{t.amount > 0 ? '+' : '-'}
									{t.amount.toLocaleString('en-IN', {
										style: 'currency',
										currency: 'INR',
										signDisplay: 'never'
									})}
								</p>

								<Button
									variant="outline"
									size="icon-sm"
									type="button"
									onclick={() => (showDetailsId = 0)}
								>
									<Icon icon="material-symbols:chevron-left-rounded" class="text-lg" />
								</Button>
							</div>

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
								<span class="text-xs opacity-75">
									Exclude from Cash Flow (Self-transfer / CC Bill)
								</span>
								<Checkbox name="excludeFromCashflow" checked={t.excludeFromCashflow} />
							</label>

							<div class="flex gap-2">
								<Button size="sm" class="rounded-xl grow" type="submit">Update</Button>
								<Button
									variant="destructive"
									size="icon-sm"
									class="rounded-xl"
									type="submit"
									formaction="?/delete"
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
										class="h-7 text-xs rounded-lg w-24"
										required
									/>
									<NativeSelect.Root
										name="splitTag"
										bind:value={splitTag}
										size="sm"
										class="rounded-lg grow"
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
										class="h-7 text-xs rounded-lg grow"
									/>
									<Button variant="outline" size="xs" class="rounded-lg" type="submit">
										Split
									</Button>
								</div>
							</form>
						</div>
					</div>
				{/key}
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

			<div class="grid grid-cols-2 gap-2">
				<div class="flex flex-col gap-1">
					<Label for="add-txn-amt" class="text-xs">Amount (₹)</Label>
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
					<Label for="add-txn-date" class="text-xs">Date & Time</Label>
					<Input
						id="add-txn-date"
						type="datetime-local"
						name="date"
						value={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
							.toISOString()
							.slice(0, 16)}
						class="text-xs"
					/>
				</div>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="add-txn-acc" class="text-xs">Account</Label>
				<NativeSelect.Root id="add-txn-acc" name="accountId" class="w-full" required>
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

			<div class="grid grid-cols-2 gap-2">
				<div class="flex flex-col gap-1">
					<Label for="add-txn-merchant" class="text-xs">Merchant / Payee</Label>
					<Input
						id="add-txn-merchant"
						type="text"
						name="merchant"
						list="merchant-options"
						placeholder="e.g. Swiggy"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<Label for="add-txn-tag" class="text-xs">Tag</Label>
					<NativeSelect.Root id="add-txn-tag" name="tag" class="w-full">
						<NativeSelect.Option value="">Auto-detect</NativeSelect.Option>
						{#each tags as tag}
							<NativeSelect.Option value={tag}>{tag}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</div>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="add-txn-notes" class="text-xs">Notes (optional)</Label>
				<Textarea id="add-txn-notes" name="notes" rows={2} placeholder="Add any details..." />
			</div>

			<Button class="mt-1" type="submit">Save Transaction</Button>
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

		<form action="?/createGroup" method="post" use:enhance class="flex gap-2">
			<Input
				type="text"
				name="name"
				placeholder="e.g. Goa Trip or Amazon Return"
				class="h-8 rounded-xl grow"
				required
			/>
			<NativeSelect.Root name="kind" size="sm" class="rounded-xl">
				<NativeSelect.Option value="group">Group</NativeSelect.Option>
				<NativeSelect.Option value="refund">Refund</NativeSelect.Option>
			</NativeSelect.Root>
			<Button size="sm" class="rounded-xl" type="submit">Create</Button>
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
