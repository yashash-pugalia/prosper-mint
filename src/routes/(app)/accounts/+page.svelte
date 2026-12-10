<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import BankLogo from '#lib/components/BankLogo.svelte';
	import Icon from '@iconify/svelte';
	import { onMount, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';

	let { data, form } = $props();

	let uploadPdfModal: HTMLDialogElement;
	let discoverModal: HTMLDialogElement;
	let walletModal: HTMLDialogElement;
	let editAccountModal: HTMLDialogElement;
	let autoDiscoverForm: HTMLFormElement;

	let dob = $state(untrack(() => data.user?.dob ?? ''));
	let phone = $state(untrack(() => data.user?.phone ?? ''));
	let customerId = $state(untrack(() => data.user?.customerId ?? ''));
	let customPassword = $state('');
	let selectedAccountId = $state(0);
	let txnPage = $state(0);
	const TXN_PAGE_SIZE = 5;

	type AccountRow = (typeof data.accounts)[number];
	let editingAccount = $state<AccountRow | null>(null);

	type DiscoveredAccount = {
		type: 'savings' | 'credit';
		institution: string;
		accountNo: string;
		balance: number;
		creditLimit: number | null;
		availableLimit: number | null;
		cardName: string | null;
		minimumDue: number | null;
		dueDate: string | null;
		statementDate: string | null;
		periodStart?: string | null;
		label: string;
		sourceSubject: string;
		alreadyAdded: boolean;
		gmailMessageId?: string;
		gmailConnectionId?: number;
		filename?: string;
		stagedStorageKey?: string | null;
		sha256?: string | null;
		sizeBytes?: number | null;
		extraStatements?: {
			statementDate: string | null;
			periodStart?: string | null;
			gmailMessageId?: string;
			gmailConnectionId?: number;
			filename?: string;
		}[];
		transactions: {
			date: string;
			description: string;
			merchant: string;
			amount: number;
			tag?: string | null;
			excludeFromCashflow?: boolean;
		}[];
	};
	let discovery = $state<{
		connectionId: number;
		connectionEmail: string;
		query: string;
		emailCount: number;
		needsDobOrPassword: boolean;
		accounts: DiscoveredAccount[];
		lockedSubjects: string[];
		errors: string[];
	} | null>(null);
	let lastConfirmedKey = $state('');
	let discovering = $state(false);
	let syncingAlertsId = $state(0);
	let syncingStatementsId = $state(0);
	let openingPdfId = $state(0);

	async function openStatementPdf(cycleId: number) {
		if (openingPdfId === cycleId) return;
		openingPdfId = cycleId;
		// Open blank tab synchronously on click so browsers don't popup-block after await.
		const tab = window.open('', '_blank');
		if (tab) tab.opener = null;
		try {
			const res = await fetch(`/api/statements/${cycleId}?format=json`);
			if (!res.ok) throw new Error(await res.text());

			const { url } = (await res.json()) as { url: string };

			if (tab) tab.location.href = url;
			else window.open(url, '_blank', 'noopener,noreferrer');
		} catch (err) {
			tab?.close();
			toast.error(err instanceof Error ? err.message : 'Failed to open statement PDF');
		} finally {
			openingPdfId = 0;
		}
	}

	const formatDate = (d: string | Date | null | undefined) => {
		if (!d) return '—';
		const parsed = d instanceof Date ? d : new Date(d);
		return Number.isNaN(parsed.getTime())
			? String(d)
			: parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
	};

	const typeLabel: Record<string, string> = {
		savings: 'Bank',
		credit: 'Credit',
		wallet: 'Wallet',
		cash: 'Cash'
	};

	const bankAccounts = $derived(data.accounts.filter((a) => a.type === 'savings'));
	const creditCards = $derived(data.accounts.filter((a) => a.type === 'credit'));
	const walletAndCash = $derived(
		data.accounts.filter((a) => a.type === 'wallet' || a.type === 'cash')
	);
	const allSelectableAccounts = $derived([...bankAccounts, ...creditCards, ...walletAndCash]);
	const activeAccount = $derived(
		allSelectableAccounts.find((a) => a.id === selectedAccountId) ??
			allSelectableAccounts[0] ??
			null
	);
	const activeAccountTxns = $derived(
		activeAccount ? data.accountTransactions.filter((t) => t.accountId === activeAccount.id) : []
	);
	const totalTxnPages = $derived(Math.max(1, Math.ceil(activeAccountTxns.length / TXN_PAGE_SIZE)));
	$effect(() => {
		if (txnPage >= totalTxnPages) txnPage = totalTxnPages - 1;
	});
	const paginatedTxns = $derived(
		activeAccountTxns.slice(txnPage * TXN_PAGE_SIZE, (txnPage + 1) * TXN_PAGE_SIZE)
	);
	const activeCardCycles = $derived(
		activeAccount?.type === 'credit'
			? data.cardCycles.filter((c) => c.accountId === activeAccount.id)
			: []
	);
	const activeSavingsStatements = $derived(
		activeAccount?.type === 'savings'
			? data.cardCycles.filter((c) => c.accountId === activeAccount.id)
			: []
	);
	const activeAccountNet = $derived(activeAccountTxns.reduce((sum, t) => sum + t.amount, 0));

	function selectAccount(id: number) {
		selectedAccountId = id;
		txnPage = 0;
	}

	$effect(() => {
		if (form?.message) toast(form.message);
	});
	$effect(() => {
		if (form?.discovery) {
			discovery = form.discovery;
			lastConfirmedKey = '';
			discovering = false;
			uploadPdfModal?.close();
			discoverModal?.showModal();
		}
	});
	$effect(() => {
		if (form?.confirmedAccount && discovery) {
			const confirmed = form.confirmedAccount;
			const key = `${confirmed.type}:${confirmed.institution}:${confirmed.accountNo}`;
			if (key !== lastConfirmedKey) {
				lastConfirmedKey = key;
				discovery = {
					...discovery,
					accounts: discovery.accounts.filter(
						(a) => `${a.type}:${a.institution}:${a.accountNo}` !== key
					)
				};
			}
		}
	});

	function openEditAccount(account: AccountRow) {
		editingAccount = account;
		editAccountModal?.showModal();
	}

	onMount(() => {
		uploadPdfModal = document.getElementById('uploadPdfModal') as HTMLDialogElement;
		discoverModal = document.getElementById('discoverModal') as HTMLDialogElement;
		walletModal = document.getElementById('walletModal') as HTMLDialogElement;
		editAccountModal = document.getElementById('editAccountModal') as HTMLDialogElement;
		if (page.url.searchParams.get('gmail') === 'connected') {
			toast.success('Gmail connected');
		}
		if (page.url.searchParams.get('discover') === '1' && data.gmailConnections.length > 0) {
			discovering = true;
			discoverModal?.showModal();
			autoDiscoverForm?.requestSubmit();
		}
	});
</script>

<div class="flex flex-col gap-6 py-2">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold tracking-tight">Accounts</h1>
			<p class="text-xs opacity-60 mt-0.5">
				Gmail sync, bank accounts, credit card cycles, wallets & cash
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<a href="/api/gmail/connect" class="btn btn-sm sm:btn-md btn-neutral rounded-xl">
				<Icon icon="mdi:gmail" class="text-lg" />
				Connect to Gmail
			</a>
			<button
				class="btn btn-sm sm:btn-md bg-base-100 border rounded-xl shadow-sm"
				onclick={() => uploadPdfModal.showModal()}
			>
				<Icon icon="material-symbols:upload-file-outline" class="text-lg" />
				Upload Statement PDF
			</button>
			<button
				class="btn btn-sm sm:btn-md bg-base-100 border rounded-xl shadow-sm"
				onclick={() => walletModal.showModal()}
			>
				<Icon icon="material-symbols:account-balance-wallet-outline" class="text-lg" />
				Add Wallet / Cash
			</button>
		</div>
	</div>

	{#if data.gmailConnections.length > 0}
		<div class="flex flex-col gap-2">
			{#each data.gmailConnections as conn}
				<div
					class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-base-100 px-4 py-2.5 shadow-sm"
				>
					<div class="flex flex-wrap items-center gap-2.5">
						<Icon icon="mdi:gmail" class="text-lg opacity-80" />
						<span class="font-medium text-sm">{conn.email}</span>
						<span
							class="badge badge-xs py-2"
							class:badge-success={conn.status === 'active'}
							class:badge-error={conn.status !== 'active'}
						>
							{conn.status}
						</span>
						{#if conn.lastSyncedAt}
							<span class="text-[11px] opacity-60">
								Synced {formatDate(conn.lastSyncedAt)}
							</span>
						{/if}
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<form
							action="?/syncAlerts"
							method="post"
							use:enhance={() => {
								syncingAlertsId = conn.id;
								return async ({ update }) => {
									await update();
									syncingAlertsId = 0;
								};
							}}
						>
							<input type="hidden" name="connectionId" value={conn.id} />
							<button
								class="btn btn-xs sm:btn-sm bg-base-200 border-0 rounded-xl"
								type="submit"
								disabled={syncingAlertsId === conn.id}
							>
								{#if syncingAlertsId === conn.id}
									<span class="loading loading-spinner loading-xs"></span>
								{:else}
									<Icon icon="material-symbols:sync-rounded" />
								{/if}
								Sync Alerts
							</button>
						</form>
						<form
							action="?/syncStatements"
							method="post"
							use:enhance={() => {
								syncingStatementsId = conn.id;
								return async ({ update }) => {
									await update();
									syncingStatementsId = 0;
								};
							}}
						>
							<input type="hidden" name="connectionId" value={conn.id} />
							<button
								class="btn btn-xs sm:btn-sm bg-base-200 border-0 rounded-xl"
								type="submit"
								disabled={syncingStatementsId === conn.id}
							>
								{#if syncingStatementsId === conn.id}
									<span class="loading loading-spinner loading-xs"></span>
								{:else}
									<Icon icon="material-symbols:cloud-upload-outline" />
								{/if}
								Sync Statements
							</button>
						</form>
						<form
							action="?/discoverAccounts"
							method="post"
							use:enhance={() => {
								discovering = true;
								discoverModal?.showModal();
								return async ({ update }) => {
									await update();
									discovering = false;
								};
							}}
						>
							<input type="hidden" name="connectionId" value={conn.id} />
							<input type="hidden" name="dob" value={dob} />
							<input type="hidden" name="phone" value={phone} />
							<input type="hidden" name="customerId" value={customerId} />
							<button class="btn btn-xs sm:btn-sm btn-neutral rounded-xl" type="submit">
								<Icon icon="material-symbols:auto-awesome" />
								Discover Accounts
							</button>
						</form>
						<form action="?/disconnectGmail" method="post" use:enhance>
							<input type="hidden" name="connectionId" value={conn.id} />
							<button class="btn btn-xs sm:btn-sm btn-ghost text-error rounded-xl" type="submit">
								Disconnect
							</button>
						</form>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Unified Single-Select Account Strip (Bank Accounts, Credit Cards, Wallets, Cash) -->
	{#if allSelectableAccounts.length === 0}
		<div class="bg-base-100 rounded-2xl border p-6 text-sm opacity-60 shadow-sm">
			No accounts added yet. Connect Gmail, upload a statement PDF, or add a wallet/cash account.
		</div>
	{:else}
		<section class="flex flex-col gap-3">
			<div class="flex items-center justify-between">
				<h2 class="text-xs font-semibold uppercase tracking-wider opacity-60">
					All Accounts ({allSelectableAccounts.length})
				</h2>
				<span class="text-xs opacity-50">Select an account to view details & transactions</span>
			</div>

			<div class="flex gap-2 overflow-x-auto bg-base-100/80 border rounded-2xl p-2 shadow-sm">
				{#each allSelectableAccounts as acc (acc.id)}
					{@const isSelected = activeAccount?.id === acc.id}
					<button
						type="button"
						onclick={() => selectAccount(acc.id)}
						class="flex flex-col justify-between min-w-52 max-w-60 p-3 rounded-xl border text-left transition-all shrink-0"
						class:bg-neutral={isSelected}
						class:text-neutral-content={isSelected}
						class:bg-base-100={!isSelected}
						class:hover:bg-base-200={!isSelected}
						class:opacity-60={acc.isClosed && !isSelected}
					>
						<div class="flex items-center justify-between gap-2 w-full">
							<div class="flex items-center gap-1.5 min-w-0">
								<BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
								<span class="text-[11px] font-medium uppercase tracking-wide opacity-75 truncate">
									{acc.institution}
								</span>
							</div>
							{#if acc.type === 'savings' || acc.type === 'credit'}
								<span class="font-mono text-xs opacity-75 shrink-0">
									**{acc.accountNo.slice(-4)}
								</span>
							{/if}
						</div>
						<div class="font-semibold text-sm mt-2 truncate">
							{acc.nickname ||
								acc.cardName ||
								(acc.type === 'credit'
									? 'Credit Card'
									: acc.type === 'savings'
										? 'Savings Account'
										: acc.institution)}
						</div>
						<div class="text-xs opacity-70 tabular-nums mt-0.5 truncate">
							{typeLabel[acc.type] ?? acc.type} · {acc.type === 'credit' ? 'Due ' : ''}₹{(
								acc.balance ?? 0
							).toLocaleString('en-IN')}
						</div>
					</button>
				{/each}
			</div>
		</section>

		{#if activeAccount}
			<!-- Selected Account Details -->
			{#if activeAccount.type === 'savings'}
				<div
					class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12"
					class:opacity-60={activeAccount.isClosed}
				>
					<div
						class="md:col-span-6 flex flex-col justify-between border-b md:border-b-0 md:border-r"
					>
						<div>
							<div class="flex items-center gap-2.5 px-5 py-3.5 border-b">
								<BankLogo institution={activeAccount.institution} />
								<div class="min-w-0">
									<span class="font-semibold text-sm tracking-wide">
										{activeAccount.nickname || activeAccount.institution}
									</span>
									{#if activeAccount.nickname}
										<span class="text-xs opacity-60 ml-1.5">{activeAccount.institution}</span>
									{/if}
								</div>
								{#if activeAccount.isClosed}
									<span class="badge badge-xs badge-ghost">Closed</span>
								{/if}
								{#if !activeAccount.includeInNetWorth}
									<span class="badge badge-xs badge-warning badge-outline">Excluded</span>
								{/if}
								<div class="ml-auto flex items-center gap-1">
									<button
										type="button"
										class="btn btn-ghost btn-square btn-xs"
										title="Edit Account"
										onclick={() => activeAccount && openEditAccount(activeAccount)}
									>
										<Icon icon="material-symbols:edit-outline-rounded" class="text-base" />
									</button>
									<form action="?/delete" method="post" use:enhance>
										<input type="hidden" value={activeAccount.id} name="id" />
										<button
											class="btn btn-ghost btn-square btn-xs text-error"
											type="submit"
											title="Remove this Account"
										>
											<Icon icon="material-symbols:delete-outline-rounded" class="text-base" />
										</button>
									</form>
								</div>
							</div>
							<div class="px-5 pt-5 pb-3">
								<div class="text-3xl font-bold tabular-nums">
									<span class="text-lg align-top opacity-70 mr-0.5">
										₹
									</span>{activeAccount.balance.toLocaleString('en-IN')}
								</div>
								{#if activeAccount.lastSyncedAt}
									<div class="text-[11px] opacity-55 mt-1">
										Updated {formatDate(activeAccount.lastSyncedAt)}
									</div>
								{/if}
							</div>
						</div>
						<div class="h-16 w-full bg-gradient-to-t from-emerald-500/20 to-transparent"></div>
					</div>

					<div class="md:col-span-6 p-5 flex flex-col justify-between gap-2.5">
						{#each [{ name: 'Account Number', value: activeAccount.accountNo }, { name: 'IFSC Code', value: activeAccount.ifsc }, { name: 'Swift BIC', value: activeAccount.swift }, { name: "Holder's Name", value: data.user?.name ?? '' }] as { name, value }}
							<div class="flex gap-2 justify-between items-center text-sm">
								<span class="uppercase text-xs font-medium tracking-wider opacity-60">{name}</span>
								<button
									class="btn btn-ghost btn-xs font-semibold tabular-nums"
									onclick={() => {
										if (value !== null) {
											navigator.clipboard.writeText(value.toString());
											toast.success('Copied to clipboard');
										}
									}}
								>
									{value || '—'}
									<Icon icon="material-symbols:content-copy-outline-rounded" class="opacity-60" />
								</button>
							</div>
						{/each}

						<button
							class="btn btn-sm bg-base-200 border-0 rounded-xl mt-2"
							onclick={() => {
								if (!activeAccount) return;
								navigator.clipboard.writeText(
									`Bank Name: ${activeAccount.institution}\nAccount Number: ${activeAccount.accountNo}\nIFSC Code: ${activeAccount.ifsc ?? ''}\nSwift BIC: ${activeAccount.swift ?? ''}\nHolder's Name: ${data.user?.name ?? ''}`
								);
								toast.success('Copied all details to clipboard');
							}}
						>
							Copy all details
						</button>
					</div>
				</div>

				{#if activeSavingsStatements.length > 0}
					<div class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
						<div class="flex items-center justify-between px-5 py-3 border-b">
							<span class="font-semibold text-sm">Monthly Statements</span>
							<span class="text-xs opacity-60">{activeSavingsStatements.length} statement(s)</span>
						</div>
						<div class="divide-y">
							{#each activeSavingsStatements as stmt}
								<div class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
									<div>
										<div class="font-medium">
											{#if stmt.periodStart && stmt.statementDate}
												{formatDate(stmt.periodStart)} – {formatDate(stmt.statementDate)}
											{:else if stmt.statementDate}
												Statement {formatDate(stmt.statementDate)}
											{:else}
												{stmt.filename || 'Bank Statement'}
											{/if}
										</div>
										<div class="text-xs opacity-60">
											{stmt.filename || 'Statement PDF'}
											{#if stmt.storageKey}
												· Saved in R2
											{/if}
										</div>
									</div>
									<div class="flex items-center gap-3 ml-auto">
										{#if stmt.closingBalance !== null}
											<span class="font-semibold tabular-nums">
												₹{stmt.closingBalance.toLocaleString('en-IN')}
											</span>
										{/if}
										{#if stmt.storageKey || (stmt.gmailMessageId && stmt.gmailConnectionId)}
											<button
												type="button"
												class="btn btn-xs btn-ghost rounded-lg"
												disabled={openingPdfId === stmt.id}
												onclick={() => openStatementPdf(stmt.id)}
												title={stmt.storageKey ? 'Open saved PDF (R2)' : 'Fetch PDF from Gmail'}
											>
												{#if openingPdfId === stmt.id}
													<span class="loading loading-spinner loading-xs"></span>
												{:else}
													<Icon icon="material-symbols:picture-as-pdf-outline" class="text-base" />
												{/if}
												PDF
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			{:else if activeAccount.type === 'credit'}
				{@const used =
					activeAccount.creditLimit && activeAccount.availableLimit !== null
						? Math.max(0, activeAccount.creditLimit - activeAccount.availableLimit)
						: activeAccount.balance}
				{@const utilPct = activeAccount.creditLimit
					? Math.round((used / activeAccount.creditLimit) * 100)
					: 0}
				<div class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
					<div class="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x">
						<div class="p-5">
							<div class="text-xs font-medium opacity-60">Limit</div>
							<div class="text-2xl font-bold tabular-nums mt-1">
								{activeAccount.creditLimit !== null
									? `₹${activeAccount.creditLimit.toLocaleString('en-IN')}`
									: '—'}
							</div>
							<div class="text-xs opacity-50 mt-1">Total credit limit</div>
						</div>
						<div class="p-5">
							<div class="text-xs font-medium opacity-60">Amount Due</div>
							<div class="text-2xl font-bold tabular-nums mt-1">
								₹{(activeAccount.balance ?? 0).toLocaleString('en-IN')}
							</div>
							<div class="text-xs opacity-50 mt-1">
								{#if activeAccount.minimumDue !== null}
									Min due ₹{activeAccount.minimumDue.toLocaleString('en-IN')}
								{:else}
									Statement due
								{/if}
							</div>
						</div>
						<div class="p-5">
							<div class="text-xs font-medium opacity-60">Available</div>
							<div class="text-2xl font-bold tabular-nums mt-1">
								{activeAccount.availableLimit !== null
									? `₹${activeAccount.availableLimit.toLocaleString('en-IN')}`
									: '—'}
							</div>
							<div class="text-xs opacity-50 mt-1">Available to spend</div>
						</div>
						<div class="p-5">
							<div class="text-xs font-medium opacity-60">Utilization</div>
							<div class="text-2xl font-bold tabular-nums mt-1">{utilPct}%</div>
							<div class="text-xs opacity-50 mt-1">
								{activeAccount.dueDate ? `Due ${formatDate(activeAccount.dueDate)}` : 'Credit used'}
							</div>
						</div>
						<div class="p-5 flex flex-col justify-between col-span-2 sm:col-span-1">
							<div>
								<div class="text-xs font-medium opacity-60 truncate">
									{activeAccount.nickname || activeAccount.cardName || activeAccount.institution}
								</div>
								<div class="font-mono font-semibold text-lg mt-1">
									**** {activeAccount.accountNo.slice(-4)}
								</div>
							</div>
							<div class="flex items-center justify-between gap-2 mt-3">
								<a
									href="/transactions?accountId={activeAccount.id}"
									class="text-xs font-semibold link link-hover opacity-75 whitespace-nowrap"
								>
									Transactions →
								</a>
								<div class="flex items-center gap-1">
									<button
										type="button"
										class="btn btn-ghost btn-xs"
										title="Edit Card"
										onclick={() => activeAccount && openEditAccount(activeAccount)}
									>
										<Icon icon="material-symbols:edit-outline-rounded" class="text-base" />
									</button>
									<form action="?/delete" method="post" use:enhance>
										<input type="hidden" value={activeAccount.id} name="id" />
										<button
											class="btn btn-ghost btn-xs text-error"
											type="submit"
											title="Remove this Card"
										>
											<Icon icon="material-symbols:delete-outline-rounded" class="text-base" />
										</button>
									</form>
								</div>
							</div>
						</div>
					</div>
				</div>

				{#if activeCardCycles.length > 0}
					<div class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
						<div class="flex items-center justify-between px-5 py-3 border-b">
							<span class="font-semibold text-sm">Statement Cycles</span>
							<span class="text-xs opacity-60">{activeCardCycles.length} cycle(s)</span>
						</div>
						<div class="divide-y">
							{#each activeCardCycles as cycle}
								<div class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
									<div>
										<div class="font-medium">
											{cycle.statementDate
												? `Statement ${formatDate(cycle.statementDate)}`
												: cycle.filename || 'Statement Cycle'}
										</div>
										<div class="text-xs opacity-60">
											Due {formatDate(cycle.dueDate)}
											{#if cycle.minimumAmountDue !== null}
												· Min ₹{cycle.minimumAmountDue.toLocaleString('en-IN')}
											{/if}
										</div>
									</div>
									<div class="flex items-center gap-3 ml-auto">
										<span class="font-semibold tabular-nums">
											₹{cycle.totalAmountDue.toLocaleString('en-IN')}
										</span>
										<form action="?/toggleCyclePaid" method="post" use:enhance>
											<input type="hidden" name="cycleId" value={cycle.id} />
											<input type="hidden" name="paid" value={cycle.paid ? 'false' : 'true'} />
											<button
												type="submit"
												class="badge badge-sm py-2.5 cursor-pointer"
												class:badge-success={cycle.paid}
												class:badge-outline={!cycle.paid}
											>
												{cycle.paid ? 'Paid ✓' : 'Mark Paid'}
											</button>
										</form>
										{#if cycle.storageKey || (cycle.gmailMessageId && cycle.gmailConnectionId)}
											<button
												type="button"
												class="btn btn-xs btn-ghost rounded-lg"
												disabled={openingPdfId === cycle.id}
												onclick={() => openStatementPdf(cycle.id)}
												title={cycle.storageKey ? 'Open saved PDF (R2)' : 'Fetch PDF from Gmail'}
											>
												{#if openingPdfId === cycle.id}
													<span class="loading loading-spinner loading-xs"></span>
												{:else}
													<Icon icon="material-symbols:picture-as-pdf-outline" class="text-base" />
												{/if}
												PDF
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			{:else}
				<!-- Wallet or Cash on Hand detail card -->
				<div
					class="bg-base-100 rounded-2xl border p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
				>
					<div class="flex items-center gap-3.5 min-w-0">
						<BankLogo institution={activeAccount.institution} sizeClass="w-10 h-10" />
						<div class="min-w-0">
							<div class="flex items-center gap-2">
								<span class="font-bold text-base truncate">
									{activeAccount.nickname || activeAccount.institution}
								</span>
								<span class="badge badge-xs badge-ghost uppercase">{activeAccount.type}</span>
								{#if !activeAccount.includeInNetWorth}
									<span class="badge badge-xs badge-warning badge-outline">Excluded</span>
								{/if}
							</div>
							<div class="text-xs opacity-60 mt-0.5">
								{activeAccount.type === 'cash' ? 'Physical cash on hand' : 'Prepaid wallet balance'}
							</div>
						</div>
					</div>
					<div class="flex items-center gap-4 ml-auto">
						<div class="text-2xl font-bold tabular-nums">
							₹{activeAccount.balance.toLocaleString('en-IN')}
						</div>
						<div class="flex items-center gap-1">
							<button
								type="button"
								class="btn btn-ghost btn-sm btn-square"
								title="Edit"
								onclick={() => activeAccount && openEditAccount(activeAccount)}
							>
								<Icon icon="material-symbols:edit-outline-rounded" class="text-lg" />
							</button>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={activeAccount.id} name="id" />
								<button
									class="btn btn-ghost btn-sm btn-square text-error"
									type="submit"
									title="Delete"
								>
									<Icon icon="material-symbols:delete-outline-rounded" class="text-lg" />
								</button>
							</form>
						</div>
					</div>
				</div>
			{/if}

			<!-- Recent Transactions for the selected account (max 5 per page, truncated) -->
			<div class="bg-base-100 rounded-2xl border shadow-sm overflow-hidden">
				<div class="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b">
					<div class="flex items-center gap-2">
						<span class="font-semibold text-sm">Recent Transactions</span>
						<span class="text-xs opacity-60 truncate max-w-48">
							{activeAccount.nickname || activeAccount.cardName || activeAccount.institution}
						</span>
					</div>
					<div class="flex items-center gap-3 text-xs tabular-nums">
						<span class="opacity-70">{activeAccountTxns.length} transaction(s)</span>
						{#if activeAccountTxns.length > 0}
							<span class="font-semibold" class:text-success={activeAccountNet > 0}>
								{activeAccountNet > 0 ? '+' : '-'}₹{Math.abs(activeAccountNet).toLocaleString(
									'en-IN',
									{
										maximumFractionDigits: 2
									}
								)}
							</span>
						{/if}
						<a
							href="/transactions?accountId={activeAccount.id}"
							class="font-semibold link link-hover opacity-75"
						>
							View all →
						</a>
					</div>
				</div>

				{#if activeAccountTxns.length === 0}
					<p class="p-5 text-sm opacity-60">No transactions recorded for this account yet.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="table table-fixed w-full">
							<thead class="sr-only">
								<tr>
									<th class="w-28">Date</th>
									<th class="w-28">Amount</th>
									<th>Merchant / Notes</th>
									<th class="w-28">Tag</th>
								</tr>
							</thead>
							<tbody>
								{#each paginatedTxns as t (t.id)}
									<tr class="row-hover">
										<td class="w-28">
											<div class="text-xs font-medium truncate">
												{t.createdAt.toLocaleString('en-IN', {
													month: 'short',
													day: 'numeric',
													year: 'numeric'
												})}
											</div>
											<div class="text-[11px] opacity-60 truncate">
												{t.createdAt.toLocaleString('en-IN', {
													hour: 'numeric',
													minute: '2-digit',
													hour12: true
												})}
											</div>
										</td>
										<td
											class="w-28 font-semibold text-sm tabular-nums whitespace-nowrap"
											class:text-success={t.amount > 0}
										>
											{t.amount > 0 ? '+' : '-'}₹{Math.abs(t.amount).toLocaleString('en-IN', {
												minimumFractionDigits: 2,
												maximumFractionDigits: 2
											})}
										</td>
										<td class="max-w-0">
											<div class="text-sm font-medium truncate">
												{t.merchant || t.notes || 'Transaction'}
											</div>
											{#if t.notes && t.notes !== t.merchant}
												<div class="text-xs opacity-50 truncate">{t.notes}</div>
											{/if}
										</td>
										<td class="w-28 text-right">
											{#if t.tag}
												<span
													class="badge badge-sm badge-ghost uppercase text-[10px] tracking-wider max-w-full truncate"
												>
													{t.tag}
												</span>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>

					{#if totalTxnPages > 1}
						<div class="flex items-center justify-between px-5 py-2.5 border-t text-xs">
							<span class="opacity-60 tabular-nums">
								Showing {txnPage * TXN_PAGE_SIZE + 1}–{Math.min(
									(txnPage + 1) * TXN_PAGE_SIZE,
									activeAccountTxns.length
								)} of {activeAccountTxns.length}
							</span>
							<div class="flex items-center gap-1.5">
								<button
									type="button"
									class="btn btn-xs btn-ghost rounded-lg"
									disabled={txnPage === 0}
									onclick={() => (txnPage = Math.max(0, txnPage - 1))}
								>
									← Prev
								</button>

								<span class="px-1.5 font-medium tabular-nums">{txnPage + 1} / {totalTxnPages}</span>

								<button
									type="button"
									class="btn btn-xs btn-ghost rounded-lg"
									disabled={txnPage >= totalTxnPages - 1}
									onclick={() => (txnPage = Math.min(totalTxnPages - 1, txnPage + 1))}
								>
									Next →
								</button>
							</div>
						</div>
					{/if}
				{/if}
			</div>
		{/if}
	{/if}
</div>

<!-- Add Wallet / Cash Modal -->
<dialog id="walletModal" class="modal">
	<div class="modal-box rounded-2xl max-w-sm">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		<form
			class="flex flex-col gap-3"
			action="?/addWalletOrCash"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					walletModal.close();
				};
			}}
		>
			<h3 class="font-bold text-lg">Add Wallet or Cash</h3>
			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Type</span>
				<select name="type" class="select w-full rounded-xl">
					<option value="wallet">Prepaid Wallet (Amazon Pay, PayTM, etc.)</option>
					<option value="cash">Cash on Hand</option>
				</select>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Name</span>
				<input
					type="text"
					name="nickname"
					class="input w-full rounded-xl"
					placeholder="e.g. Amazon Pay or Wallet Cash"
					required
				/>
			</label>
			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Current Balance (₹)</span>
				<input
					type="number"
					step="0.01"
					name="balance"
					class="input w-full rounded-xl"
					value="0"
					required
				/>
			</label>
			<button class="btn btn-neutral rounded-xl mt-1" type="submit">Save</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<!-- Edit Account Metadata Modal -->
<dialog id="editAccountModal" class="modal">
	<div class="modal-box rounded-2xl max-w-sm">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>
		{#if editingAccount}
			<form
				class="flex flex-col gap-3"
				action="?/updateAccountMeta"
				method="post"
				use:enhance={() => {
					return async ({ update }) => {
						await update();
						editAccountModal.close();
					};
				}}
			>
				<h3 class="font-bold text-lg">Edit {editingAccount.institution}</h3>
				<input type="hidden" name="id" value={editingAccount.id} />

				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">Nickname</span>
					<input
						type="text"
						name="nickname"
						class="input w-full rounded-xl"
						value={editingAccount.nickname ?? ''}
						placeholder={editingAccount.cardName || editingAccount.institution}
					/>
				</label>

				<label class="flex flex-col gap-1">
					<span class="text-xs font-medium opacity-75">
						{editingAccount.type === 'credit' ? 'Amount Due (₹)' : 'Balance (₹)'}
					</span>
					<input
						type="number"
						step="0.01"
						name="balance"
						class="input w-full rounded-xl"
						value={editingAccount.balance}
					/>
				</label>

				{#if editingAccount.type === 'credit'}
					<label class="flex flex-col gap-1">
						<span class="text-xs font-medium opacity-75">Card Name</span>
						<input
							type="text"
							name="cardName"
							class="input w-full rounded-xl"
							value={editingAccount.cardName ?? ''}
							placeholder="e.g. Millennia, Swiggy, Tata Neu Plus"
						/>
					</label>

					<label class="flex flex-col gap-1">
						<span class="text-xs font-medium opacity-75">Add-on of Primary Card (optional)</span>
						<select
							name="parentAccountId"
							class="select w-full rounded-xl"
							value={editingAccount.parentAccountId ?? ''}
						>
							<option value="">None (Primary Card)</option>
							{#each creditCards.filter((c) => c.id !== editingAccount?.id) as card}
								<option value={card.id}>
									{card.nickname || card.cardName || card.institution} **{card.accountNo.slice(-4)}
								</option>
							{/each}
						</select>
					</label>
				{/if}

				<label class="flex items-center justify-between py-1 cursor-pointer">
					<span class="text-sm">Include in Net Worth & Cash</span>
					<input
						type="checkbox"
						class="toggle toggle-sm"
						checked={editingAccount.includeInNetWorth}
						onchange={(e) => {
							if (editingAccount) editingAccount.includeInNetWorth = e.currentTarget.checked;
						}}
					/>
					<input
						type="hidden"
						name="includeInNetWorth"
						value={String(editingAccount.includeInNetWorth)}
					/>
				</label>

				<label class="flex items-center justify-between py-1 cursor-pointer">
					<span class="text-sm">Mark Account Closed</span>
					<input
						type="checkbox"
						class="toggle toggle-sm"
						checked={editingAccount.isClosed}
						onchange={(e) => {
							if (editingAccount) editingAccount.isClosed = e.currentTarget.checked;
						}}
					/>
					<input type="hidden" name="isClosed" value={String(editingAccount.isClosed)} />
				</label>

				<div class="flex justify-between gap-2 mt-2">
					<button
						type="submit"
						formaction="?/delete"
						class="btn btn-ghost btn-sm text-error rounded-xl"
					>
						Delete
					</button>
					<button class="btn btn-neutral btn-sm rounded-xl" type="submit">Save Changes</button>
				</div>
			</form>
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<dialog id="uploadPdfModal" class="modal">
	<div class="modal-box rounded-2xl">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>

		<form
			class="flex flex-col gap-3"
			action="?/uploadPdf"
			method="post"
			enctype="multipart/form-data"
			use:enhance
		>
			<h3 class="font-bold text-lg">Upload Statement PDF</h3>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Statement PDF</span>
				<input
					type="file"
					name="pdf"
					accept="application/pdf,.pdf"
					class="file-input w-full rounded-xl"
					required
				/>
			</label>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Date of Birth (for statement password)</span>
				<input type="date" name="dob" class="input w-full rounded-xl" bind:value={dob} />
			</label>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">
					Mobile / Last 5 Digits (for SBI savings PDFs)
				</span>
				<input
					type="tel"
					name="phone"
					class="input w-full rounded-xl"
					bind:value={phone}
					placeholder="e.g. 9876512345 or 12345"
				/>
			</label>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Customer ID (for HDFC savings PDFs)</span>
				<input
					type="text"
					name="customerId"
					class="input w-full rounded-xl"
					bind:value={customerId}
					placeholder="e.g. 12345678"
				/>
			</label>

			<label class="flex flex-col gap-1">
				<span class="text-xs font-medium opacity-75">Custom PDF Password (optional)</span>
				<input
					type="password"
					name="customPassword"
					class="input w-full rounded-xl"
					bind:value={customPassword}
					placeholder="Leave blank to auto-generate"
				/>
			</label>

			<button class="btn btn-neutral rounded-xl mt-1" type="submit">Parse Statement</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>

<form
	class="hidden"
	bind:this={autoDiscoverForm}
	action="?/discoverAccounts"
	method="post"
	use:enhance={() => {
		discovering = true;
		return async ({ update }) => {
			await update();
			discovering = false;
		};
	}}
>
	<input type="hidden" name="dob" value={dob} />
	<input type="hidden" name="phone" value={phone} />
	<input type="hidden" name="customerId" value={customerId} />
</form>

<dialog id="discoverModal" class="modal">
	<div class="modal-box max-w-2xl rounded-2xl">
		<form method="dialog">
			<button class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2">✕</button>
		</form>

		<h3 class="font-bold text-lg mb-1">
			Discover Accounts {discovery?.connectionEmail ? `(${discovery.connectionEmail})` : ''}
		</h3>

		{#if discovering}
			<div class="py-8 flex items-center gap-3">
				<span class="loading loading-spinner loading-md"></span>
				<span>Scanning Gmail for bank & credit card statements...</span>
			</div>
		{:else if discovery}
			<p class="text-xs opacity-70 mb-3">
				Found {discovery.emailCount} statement PDF email(s) matching <code>{discovery.query}</code>.
			</p>

			{#if discovery.needsDobOrPassword || discovery.lockedSubjects.length > 0}
				<form
					class="bg-base-200 p-3 rounded-xl mb-4 flex flex-wrap gap-3 items-end"
					action="?/discoverAccounts"
					method="post"
					use:enhance={() => {
						discovering = true;
						return async ({ update }) => {
							await update();
							discovering = false;
						};
					}}
				>
					{#if discovery.lockedSubjects.length > 0}
						<div class="w-full text-xs text-warning-content bg-warning/20 px-2.5 py-1.5 rounded-lg">
							<strong>Password needed for:</strong>
							{discovery.lockedSubjects.join(', ')}
						</div>
					{/if}
					<input type="hidden" name="connectionId" value={discovery.connectionId} />
					<label class="flex flex-col gap-1">
						<span class="text-xs opacity-75">Date of Birth (for statement passwords)</span>
						<input type="date" name="dob" class="input input-sm rounded-lg" bind:value={dob} />
					</label>
					<label class="flex flex-col gap-1">
						<span class="text-xs opacity-75">Mobile / Last 5 (SBI)</span>
						<input
							type="tel"
							name="phone"
							class="input input-sm rounded-lg"
							bind:value={phone}
							placeholder="Last 5 or full no."
						/>
					</label>
					<label class="flex flex-col gap-1">
						<span class="text-xs opacity-75">Customer ID (HDFC savings)</span>
						<input
							type="text"
							name="customerId"
							class="input input-sm rounded-lg"
							bind:value={customerId}
							placeholder="HDFC Customer ID"
						/>
					</label>
					<label class="flex flex-col gap-1 grow">
						<span class="text-xs opacity-75">Or Custom PDF Password</span>
						<input
							type="password"
							name="customPassword"
							class="input input-sm rounded-lg"
							bind:value={customPassword}
							placeholder="Optional override"
						/>
					</label>
					<button class="btn btn-sm btn-neutral rounded-lg" type="submit">Unlock & Scan</button>
				</form>
			{/if}

			{#if discovery.accounts.length > 0}
				<div class="flex flex-col gap-3 max-h-80 overflow-y-auto mb-4">
					{#each discovery.accounts as acc}
						<div class="flex items-start gap-3 border rounded-xl p-3.5">
							<div class="grow">
								<div class="flex flex-wrap items-center gap-2">
									<BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
									<span class="font-semibold">{acc.institution}</span>
									{#if acc.cardName}
										<span class="badge badge-sm badge-ghost">{acc.cardName}</span>
									{/if}
									<span class="badge badge-sm badge-outline">
										{acc.type === 'credit' ? 'Credit Card' : 'Savings Account'}
									</span>
									<span class="font-mono text-sm">**** {acc.accountNo.slice(-4)}</span>
									{#if acc.alreadyAdded}
										<span class="badge badge-sm badge-info">Already added (will update)</span>
									{/if}
								</div>
								<div class="text-xs opacity-75 mt-1">{acc.label}</div>
								<div class="flex flex-wrap gap-4 text-xs mt-2 tabular-nums">
									<span>
										{acc.type === 'credit' ? 'Amount Due' : 'Balance'}:
										<strong>₹{acc.balance.toLocaleString('en-IN')}</strong>
									</span>
									{#if acc.minimumDue !== null}
										<span>
											Min Due: <strong>₹{acc.minimumDue.toLocaleString('en-IN')}</strong>
										</span>
									{/if}
									{#if acc.dueDate}
										<span>Due: <strong>{formatDate(acc.dueDate)}</strong></span>
									{/if}
									{#if acc.creditLimit !== null}
										<span>
											Credit Limit:
											<strong>₹{acc.creditLimit.toLocaleString('en-IN')}</strong>
										</span>
									{/if}
									<span>
										Transactions: <strong>{acc.transactions.length}</strong>
									</span>
									{#if acc.extraStatements?.length}
										<span>
											+<strong>{acc.extraStatements.length}</strong> older statement(s)
										</span>
									{/if}
								</div>
							</div>
							<form action="?/confirmAccounts" method="post" use:enhance>
								<input type="hidden" name="customPassword" value={customPassword} />
								<input type="hidden" name="accounts" value={JSON.stringify([acc])} />
								<button class="btn btn-sm btn-neutral rounded-lg" type="submit">
									{acc.alreadyAdded ? 'Review & Update' : 'Review & Add'}
								</button>
							</form>
						</div>
					{/each}
				</div>

				<div class="flex justify-end gap-2">
					<form method="dialog">
						<button class="btn btn-ghost rounded-xl">Cancel</button>
					</form>
					<p class="self-center text-xs opacity-60">Review each account before adding it.</p>
				</div>
			{:else if !discovery.needsDobOrPassword}
				<p class="text-sm opacity-70">
					{lastConfirmedKey
						? 'All discovered accounts have been reviewed.'
						: 'No supported bank/card accounts found in those PDFs yet.'}
				</p>
			{/if}

			{#if discovery.errors?.length}
				<div class="mt-3 text-xs text-error bg-error/10 p-2 rounded-xl">
					{#each discovery.errors as err}
						<div>{err}</div>
					{/each}
				</div>
			{/if}
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>close</button>
	</form>
</dialog>
