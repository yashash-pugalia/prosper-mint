<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import BankLogo from '#lib/components/BankLogo.svelte';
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

	const openAddModal = () =>
		(document.getElementById('addTransactionModal') as HTMLDialogElement | null)?.showModal();
	const closeAddModal = () =>
		(document.getElementById('addTransactionModal') as HTMLDialogElement | null)?.close();
	const openImportModal = () =>
		(document.getElementById('importModal') as HTMLDialogElement | null)?.showModal();
	const openGroupsModal = () =>
		(document.getElementById('groupsModal') as HTMLDialogElement | null)?.showModal();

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
		<button
			type="button"
			class="btn btn-sm sm:btn-md btn-neutral rounded-xl shadow-sm"
			onclick={openAddModal}
		>
			<Icon icon="material-symbols:add-rounded" class="text-lg" />
			Add Transaction
		</button>

		<div class="flex flex-wrap gap-2">
			{#if data.untaggedCount > 0}
				<form action="?/autoTag" method="post" use:enhance>
					<button
						class="btn btn-sm sm:btn-md bg-base-100 border rounded-xl shadow-sm"
						type="submit"
					>
						<Icon icon="material-symbols:auto-fix-high" class="text-base" />
						Auto-tag ({data.untaggedCount})
					</button>
				</form>
			{/if}
			<button
				class="btn btn-sm sm:btn-md bg-base-100 border rounded-xl shadow-sm"
				onclick={openGroupsModal}
			>
				<Icon icon="material-symbols:workspaces-outline" class="text-base" />
				Groups ({data.groups.length})
			</button>
			<button
				class="btn btn-sm sm:btn-md bg-base-100 border rounded-xl shadow-sm"
				onclick={openImportModal}
			>
				<Icon icon="material-symbols:upload" class="mr-1" /> Import CSV
			</button>
		</div>
	</div>

	<!-- Recurring Expenses & Refund Groups Summary -->
	{#if data.recurring.length > 0 || data.groups.length > 0}
		<div class="flex flex-wrap gap-2 items-center">
			{#if data.recurring.length > 0}
				<button
					type="button"
					onclick={() => (showRecurring = !showRecurring)}
					class="btn btn-xs sm:btn-sm bg-base-100 border rounded-xl shadow-sm"
				>
					<Icon icon="material-symbols:event-repeat-outline-rounded" />
					{data.recurring.length} Recurring Expense(s)
					<Icon
						icon={showRecurring ? 'material-symbols:expand-less' : 'material-symbols:expand-more'}
					/>
				</button>
			{/if}

			{#each data.groups as g}
				<button
					type="button"
					onclick={() => (params.groupId = params.groupId === String(g.id) ? '' : String(g.id))}
					class="btn btn-xs sm:btn-sm rounded-xl border"
					class:btn-neutral={params.groupId === String(g.id)}
					class:bg-base-100={params.groupId !== String(g.id)}
				>
					<span>{g.kind === 'refund' ? '↩' : '◈'} {g.name}</span>
					<span class="opacity-70 tabular-nums">
						Net ₹{g.netSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
					</span>
				</button>
			{/each}
		</div>

		{#if showRecurring && data.recurring.length > 0}
			<div
				class="bg-base-100 border rounded-2xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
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
			class="bg-base-100 flex flex-col w-full p-4 gap-3 border rounded-2xl shadow-sm overflow-x-auto"
		>
			<!-- Search + Fold-style filter toolbar -->
			<div class="flex flex-col gap-2.5">
				<input
					class="input input-sm sm:input-md rounded-xl w-full"
					type="text"
					placeholder="Search transactions by merchant, tag, bank, or notes..."
					bind:value={search}
				/>

				<div class="flex flex-wrap gap-2 items-center">
					<select class="select select-sm rounded-xl" bind:value={params.sortBy}>
						<option value="desc">Newest first</option>
						<option value="asc">Oldest first</option>
						<option value="amount_desc">Amount: High to Low</option>
						<option value="amount_asc">Amount: Low to High</option>
					</select>

					<select class="select select-sm rounded-xl" bind:value={params.timeRange}>
						<option value="all">All time</option>
						<option value="this_month">This month</option>
						<option value="last_month">Last month</option>
						<option value="last_30">Last 30 days</option>
					</select>

					<select class="select select-sm rounded-xl" bind:value={params.accountId}>
						<option value="">All accounts</option>
						{#each data.accounts as acc}
							<option value={String(acc.id)}>
								{acc.nickname || acc.institution} **{acc.accountNo.slice(-4)}
							</option>
						{/each}
					</select>

					<select class="select select-sm rounded-xl" bind:value={params.tag}>
						<option value="">All tags</option>
						{#each tags as tag}
							<option value={tag}>{tag}</option>
						{/each}
					</select>

					{#if data.groups.length > 0}
						<select class="select select-sm rounded-xl" bind:value={params.groupId}>
							<option value="">All groups</option>
							{#each data.groups as g}
								<option value={String(g.id)}>{g.name}</option>
							{/each}
						</select>
					{/if}

					<div class="join border rounded-xl bg-base-100">
						{#each [{ icon: 'material-symbols:arrow-circle-down-outline-rounded', type: 'income', tooltip: 'Incoming' }, { icon: 'material-symbols:arrow-circle-up-outline-rounded', type: 'expense', tooltip: 'Outgoing' }] as tab}
							<button
								class="btn btn-sm join-item tooltip btn-ghost"
								class:btn-active={params.filterTransactionType === tab.type}
								data-tip={tab.tooltip}
								onclick={() =>
									(params.filterTransactionType =
										params.filterTransactionType === tab.type ? 'all' : tab.type)}
							>
								<Icon icon={tab.icon} class="text-lg" />
							</button>
						{/each}
					</div>

					<button
						class="btn btn-sm rounded-xl border"
						class:btn-neutral={params.untagged === '1'}
						class:btn-ghost={params.untagged !== '1'}
						onclick={() => (params.untagged = params.untagged === '1' ? '' : '1')}
					>
						Untagged
						<span class="badge badge-xs">{data.untaggedCount}</span>
					</button>

					<button
						class="btn btn-sm rounded-xl border"
						class:btn-neutral={params.noMerchant === '1'}
						class:btn-ghost={params.noMerchant !== '1'}
						onclick={() => (params.noMerchant = params.noMerchant === '1' ? '' : '1')}
					>
						No Merchant
						<span class="badge badge-xs">{data.noMerchantCount}</span>
					</button>

					<div class="ml-auto flex gap-2">
						<button
							class="btn btn-sm btn-ghost rounded-xl"
							disabled={!hasActiveFilters}
							onclick={resetFilters}
						>
							Reset filters
						</button>
						<button class="btn btn-sm btn-outline rounded-xl" onclick={exportCsv}>
							<Icon icon="material-symbols:download" />
							Export
						</button>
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
								<span class="text-success">
									+{groupIn.toLocaleString('en-IN', {
										style: 'currency',
										currency: 'INR',
										signDisplay: 'never'
									})}
								</span>
							</div>
						</div>

						<table class="table rounded">
							<thead class="sr-only">
								<tr>
									<th>Select</th>
									<th>Date</th>
									<th>Amount</th>
									<th>Merchant/Payee/Payer</th>
									<th>Tag</th>
									<th>Account</th>
								</tr>
							</thead>
							<tbody>
								{#each group.items as t (t.id)}
									{@const acc = data.accounts.find((a) => a.id === t.accountId)}
									{@const grp = t.groupId ? data.groups.find((g) => g.id === t.groupId) : null}
									<tr
										class="row-hover rounded cursor-pointer"
										class:opacity-60={t.excludeFromCashflow}
										onclick={() => {
											if (selectedTrIds.length)
												selectedTrIds = selectedTrIds.includes(t.id)
													? selectedTrIds.filter((i) => i !== t.id)
													: [...selectedTrIds, t.id];
											else {
												showDetailsId = showDetailsId === t.id ? 0 : t.id;
												splitAmount = '';
												splitTag = t.tag ?? '';
												splitNotes = '';
											}
										}}
										class:bg-base-200={showDetailsId === t.id}
									>
										<td>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												bind:group={selectedTrIds}
												value={t.id}
												onclick={(e) => e.stopPropagation()}
											/>
										</td>
										<td>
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
										</td>
										<td
											class="whitespace-nowrap text-base font-semibold tabular-nums"
											class:text-success={t.amount > 0}
										>
											{t.amount > 0 ? '+' : '-'}
											{t.amount.toLocaleString('en-IN', {
												style: 'currency',
												currency: 'INR',
												signDisplay: 'never'
											})}
										</td>
										<td class="max-w-64">
											<div class="font-medium text-sm truncate">
												{t.merchant || t.notes || 'Transaction'}
											</div>
											{#if t.notes && t.notes !== t.merchant}
												<div class="text-xs opacity-50 truncate">{t.notes}</div>
											{/if}
										</td>
										<td>
											<div class="flex flex-wrap gap-1 items-center">
												{#if t.tag}
													<div
														class="badge badge-sm badge-ghost uppercase text-[10px] tracking-wider"
													>
														{t.tag}
													</div>
												{/if}
												{#if grp}
													<div class="badge badge-sm badge-outline text-[10px]">
														{grp.name}
													</div>
												{/if}
												{#if t.parentTransactionId || parentIds.has(t.id)}
													<div class="badge badge-sm badge-info badge-outline text-[10px]">
														Split
													</div>
												{/if}
												{#if t.excludeFromCashflow}
													<div class="badge badge-sm badge-warning badge-outline text-[10px]">
														Transfer
													</div>
												{/if}
											</div>
										</td>
										<td>
											{#if acc}
												<div class="flex items-center gap-1.5">
													<BankLogo institution={acc.institution} />
													<span class="text-xs font-mono opacity-60">
														**{acc.accountNo.slice(-4)}
													</span>
												</div>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/each}
			{/if}
		</div>

		<!-- Bulk Actions (persisted to Postgres) -->
		{#if selectedTrIds.length}
			<div
				class="bg-base-100 flex flex-col gap-2 w-80 sm:w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] h-max shrink-0"
				in:fly={{ y: 32 }}
			>
				<span class="badge badge-neutral badge-lg mx-auto">{selectedTrIds.length} selected</span>
				<div class="flex gap-2 text-sm font-light mx-auto tabular-nums">
					<span class="text-success">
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
					<select name="value" class="select select-sm rounded-xl grow" required>
						<option value="" disabled selected>Set tag...</option>
						{#each tags as t}
							<option value={t}>{t}</option>
						{/each}
					</select>
					<button class="btn btn-sm btn-neutral rounded-xl" type="submit">Apply</button>
				</form>

				<form action="?/bulkUpdate" method="post" use:enhance class="flex gap-1.5">
					<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
					<input type="hidden" name="actionType" value="merchant" />
					<input
						type="text"
						name="value"
						list="merchant-options"
						placeholder="Set merchant..."
						class="input input-sm rounded-xl grow"
						required
					/>
					<button class="btn btn-sm btn-neutral rounded-xl" type="submit">Apply</button>
				</form>

				{#if data.groups.length > 0}
					<form action="?/bulkUpdate" method="post" use:enhance class="flex gap-1.5">
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="group" />
						<select name="value" class="select select-sm rounded-xl grow" required>
							<option value="" disabled selected>Assign group...</option>
							{#each data.groups as g}
								<option value={g.id}>{g.name}</option>
							{/each}
						</select>
						<button class="btn btn-sm btn-neutral rounded-xl" type="submit">Apply</button>
					</form>
				{/if}

				<div class="grid grid-cols-2 gap-1.5 mt-1">
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="removeTag" />
						<button class="btn btn-xs w-full rounded-lg" type="submit">Clear Tags</button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="removeMerchant" />
						<button class="btn btn-xs w-full rounded-lg" type="submit">Clear Merchant</button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="exclude" />
						<button class="btn btn-xs w-full rounded-lg" type="submit">Exclude Cashflow</button>
					</form>
					<form action="?/bulkUpdate" method="post" use:enhance>
						<input type="hidden" name="ids" value={JSON.stringify(selectedTrIds)} />
						<input type="hidden" name="actionType" value="include" />
						<button class="btn btn-xs w-full rounded-lg" type="submit">Include Cashflow</button>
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
					<button class="btn btn-sm btn-error btn-outline w-full rounded-xl mt-1" type="submit">
						Delete Selected
					</button>
				</form>

				<button class="btn btn-sm btn-ghost rounded-xl" onclick={() => (selectedTrIds = [])}>
					Deselect All
				</button>
			</div>
		{:else}
			{#each data.transactions.filter((t) => t.id === showDetailsId) as t}
				{#key showDetailsId}
					<div
						class="bg-base-100 flex flex-col gap-3 w-80 sm:w-96 p-4 border rounded-2xl shadow-sm sticky top-[76px] h-max shrink-0"
						in:fly={{ y: 32 }}
					>
						<form class="flex flex-col gap-2" action="?/update" method="post" use:enhance>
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

								<button
									class="btn btn-sm btn-square"
									type="button"
									onclick={() => (showDetailsId = 0)}
								>
									<Icon icon="material-symbols:chevron-left-rounded" class="text-lg" />
								</button>
							</div>

							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">Tag</span>
								<select class="select select-sm w-full rounded-xl" name="tag" value={t.tag ?? ''}>
									<option value="">Untagged</option>
									{#each tags as tag}
										<option value={tag}>{tag}</option>
									{/each}
								</select>
							</label>

							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">Account</span>
								<select
									class="select select-sm w-full rounded-xl"
									name="accountId"
									value={t.accountId}
								>
									{#each data.accounts as account}
										<option value={account.id}>
											{account.nickname || account.institution} **{account.accountNo.slice(-4)}
										</option>
									{/each}
								</select>
							</label>

							{#if data.creditAccounts.length > 0}
								<label class="flex flex-col gap-1">
									<span class="text-xs opacity-75">Credit card bill paid (optional)</span>
									<select
										class="select select-sm w-full rounded-xl"
										name="linkedAccountId"
										value={t.linkedAccountId ?? ''}
									>
										<option value="">None</option>
										{#each data.creditAccounts as card}
											<option value={card.id}>
												{card.nickname || card.cardName || card.institution} **{card.accountNo.slice(
													-4
												)}
											</option>
										{/each}
									</select>
								</label>
							{/if}

							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">Merchant/Payee/Payer</span>
								<input
									type="text"
									list="merchant-options"
									class="input input-sm w-full rounded-xl"
									name="merchant"
									value={t.merchant ?? ''}
								/>
							</label>

							{#if data.groups.length > 0}
								<label class="flex flex-col gap-1">
									<span class="text-xs opacity-75">Group / Refund Group</span>
									<select
										class="select select-sm w-full rounded-xl"
										name="groupId"
										value={t.groupId ?? ''}
									>
										<option value="">None</option>
										{#each data.groups as g}
											<option value={g.id}>{g.name} ({g.kind})</option>
										{/each}
									</select>
								</label>
							{/if}

							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">Notes</span>
								<textarea
									class="textarea textarea-sm rounded-xl w-full"
									placeholder="Notes"
									name="notes"
									value={t.notes ?? ''}></textarea>
							</label>

							<label class="flex items-center justify-between gap-2 py-1 cursor-pointer">
								<span class="text-xs opacity-75">
									Exclude from Cash Flow (Self-transfer / CC Bill)
								</span>
								<input
									type="checkbox"
									name="excludeFromCashflow"
									class="checkbox checkbox-sm"
									checked={t.excludeFromCashflow}
								/>
							</label>

							<div class="flex gap-2">
								<button class="btn btn-sm btn-neutral rounded-xl grow" type="submit">Update</button>
								<button class="btn btn-sm btn-square btn-error rounded-xl" formaction="?/delete">
									<Icon icon="material-symbols:delete-outline-rounded" />
								</button>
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
										<button class="btn btn-xs btn-ghost text-info" type="submit">
											Merge Split
										</button>
									</form>
								{/if}
							</div>
							<form action="?/split" method="post" use:enhance class="flex flex-col gap-2">
								<input type="hidden" name="id" value={t.id} />
								<div class="flex gap-1.5">
									<input
										type="number"
										step="0.01"
										name="splitAmount"
										bind:value={splitAmount}
										placeholder="Split ₹"
										class="input input-xs rounded-lg w-24"
										required
									/>
									<select
										name="splitTag"
										bind:value={splitTag}
										class="select select-xs rounded-lg grow"
									>
										<option value="">Same tag</option>
										{#each tags as tag}
											<option value={tag}>{tag}</option>
										{/each}
									</select>
								</div>
								<div class="flex gap-1.5">
									<input
										type="text"
										name="splitNotes"
										bind:value={splitNotes}
										placeholder="Split note (optional)"
										class="input input-xs rounded-lg grow"
									/>
									<button class="btn btn-xs btn-outline rounded-lg" type="submit">Split</button>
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
<dialog id="addTransactionModal" class="modal">
	<div class="modal-box rounded-2xl max-w-md">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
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
						closeAddModal();
					}
				};
			}}
		>
			<h3 class="font-bold text-lg">Add Manual Transaction</h3>

			<input type="hidden" name="kind" value={addModalKind} />
			<div class="grid grid-cols-2 gap-2 bg-base-200 p-1 rounded-xl">
				<button
					type="button"
					class="btn btn-sm rounded-lg border-0"
					class:btn-neutral={addModalKind === 'expense'}
					class:btn-ghost={addModalKind !== 'expense'}
					onclick={() => (addModalKind = 'expense')}
				>
					Expense (-)
				</button>
				<button
					type="button"
					class="btn btn-sm rounded-lg border-0"
					class:btn-neutral={addModalKind === 'income'}
					class:btn-ghost={addModalKind !== 'income'}
					onclick={() => (addModalKind = 'income')}
				>
					Income (+)
				</button>
			</div>

			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">Amount (₹)</span>
					<input
						type="number"
						step="0.01"
						min="0.01"
						name="amount"
						placeholder="0.00"
						class="input w-full rounded-xl"
						required
					/>
				</label>
				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">Date & Time</span>
					<input
						type="datetime-local"
						name="date"
						value={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
							.toISOString()
							.slice(0, 16)}
						class="input w-full rounded-xl text-xs"
					/>
				</label>
			</div>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Account</span>
				<select name="accountId" class="select w-full rounded-xl" required>
					{#each data.accounts as acc}
						<option value={acc.id}>
							{acc.nickname || acc.cardName || acc.institution}{acc.type === 'savings' ||
							acc.type === 'credit'
								? ` **${acc.accountNo.slice(-4)}`
								: ''}
						</option>
					{/each}
				</select>
			</label>

			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">Merchant / Payee</span>
					<input
						type="text"
						name="merchant"
						list="merchant-options"
						placeholder="e.g. Swiggy"
						class="input w-full rounded-xl"
					/>
				</label>
				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">Tag</span>
					<select name="tag" class="select w-full rounded-xl">
						<option value="">Auto-detect</option>
						{#each tags as tag}
							<option value={tag}>{tag}</option>
						{/each}
					</select>
				</label>
			</div>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Notes (optional)</span>
				<textarea
					name="notes"
					rows="2"
					placeholder="Add any details..."
					class="textarea w-full rounded-xl"></textarea>
			</label>

			<button class="btn btn-neutral rounded-xl mt-1" type="submit">Save Transaction</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<!-- Groups & Refund Groups Modal -->
<dialog id="groupsModal" class="modal">
	<div class="modal-box rounded-2xl max-w-md">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<h3 class="font-bold text-lg mb-2">Transaction & Refund Groups</h3>
		<p class="text-xs opacity-60 mb-3">
			Group trip expenses or track purchases alongside their refunds to see net spend.
		</p>

		<form action="?/createGroup" method="post" use:enhance class="flex gap-2 mb-4">
			<input
				type="text"
				name="name"
				placeholder="e.g. Goa Trip or Amazon Return"
				class="input input-sm rounded-xl grow"
				required
			/>
			<select name="kind" class="select select-sm rounded-xl">
				<option value="group">Group</option>
				<option value="refund">Refund</option>
			</select>
			<button class="btn btn-sm btn-neutral rounded-xl" type="submit">Create</button>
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
							<button class="btn btn-xs btn-ghost text-error" type="submit">Delete</button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<ImportModal accounts={data.accounts} />
