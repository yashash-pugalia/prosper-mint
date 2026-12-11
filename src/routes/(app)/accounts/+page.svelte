<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import BankLogo from '#lib/components/BankLogo.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import Icon from '@iconify/svelte';
	import { onMount, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';

	let { data, form } = $props();

	let uploadPdfModalOpen = $state(false);
	let discoverModalOpen = $state(false);
	let walletModalOpen = $state(false);
	let editAccountModalOpen = $state(false);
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
			uploadPdfModalOpen = false;
			discoverModalOpen = true;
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
		editingAccount = { ...account };
		editAccountModalOpen = true;
	}

	onMount(() => {
		if (page.url.searchParams.get('gmail') === 'connected') {
			toast.success('Gmail connected');
		}
		if (page.url.searchParams.get('discover') === '1' && data.gmailConnections.length > 0) {
			discovering = true;
			discoverModalOpen = true;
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
			<Button href="/api/gmail/connect" size="sm" class="sm:h-10 sm:px-4 rounded-xl">
				<Icon icon="mdi:gmail" class="text-lg" />
				Connect to Gmail
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="sm:h-10 sm:px-4 bg-card rounded-xl shadow-sm"
				onclick={() => (uploadPdfModalOpen = true)}
			>
				<Icon icon="material-symbols:upload-file-outline" class="text-lg" />
				Upload Statement PDF
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="sm:h-10 sm:px-4 bg-card rounded-xl shadow-sm"
				onclick={() => (walletModalOpen = true)}
			>
				<Icon icon="material-symbols:account-balance-wallet-outline" class="text-lg" />
				Add Wallet / Cash
			</Button>
		</div>
	</div>

	{#if data.gmailConnections.length > 0}
		<div class="flex flex-col gap-2">
			{#each data.gmailConnections as conn}
				<div
					class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card px-4 py-2.5 shadow-sm"
				>
					<div class="flex flex-wrap items-center gap-2.5">
						<Icon icon="mdi:gmail" class="text-lg opacity-80" />
						<span class="font-medium text-sm">{conn.email}</span>
						<Badge
							variant={conn.status === 'active' ? 'secondary' : 'destructive'}
							class={conn.status === 'active'
								? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
								: ''}
						>
							{conn.status}
						</Badge>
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
							<Button
								variant="secondary"
								size="xs"
								class="sm:h-8 sm:px-2.5 rounded-xl"
								type="submit"
								disabled={syncingAlertsId === conn.id}
							>
								{#if syncingAlertsId === conn.id}
									<Icon icon="mdi:loading" class="animate-spin" />
								{:else}
									<Icon icon="material-symbols:sync-rounded" />
								{/if}
								Sync Alerts
							</Button>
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
							<Button
								variant="secondary"
								size="xs"
								class="sm:h-8 sm:px-2.5 rounded-xl"
								type="submit"
								disabled={syncingStatementsId === conn.id}
							>
								{#if syncingStatementsId === conn.id}
									<Icon icon="mdi:loading" class="animate-spin" />
								{:else}
									<Icon icon="material-symbols:cloud-upload-outline" />
								{/if}
								Sync Statements
							</Button>
						</form>
						<form
							action="?/discoverAccounts"
							method="post"
							use:enhance={() => {
								discovering = true;
								discoverModalOpen = true;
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
							<Button size="xs" class="sm:h-8 sm:px-2.5 rounded-xl" type="submit">
								<Icon icon="material-symbols:auto-awesome" />
								Discover Accounts
							</Button>
						</form>
						<form action="?/disconnectGmail" method="post" use:enhance>
							<input type="hidden" name="connectionId" value={conn.id} />
							<Button
								variant="ghost"
								size="xs"
								class="sm:h-8 sm:px-2.5 text-destructive rounded-xl"
								type="submit"
							>
								Disconnect
							</Button>
						</form>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Unified Single-Select Account Strip (Bank Accounts, Credit Cards, Wallets, Cash) -->
	{#if allSelectableAccounts.length === 0}
		<div class="bg-card rounded-2xl border p-6 text-sm opacity-60 shadow-sm">
			No accounts added yet. Connect Gmail, upload a statement PDF, or add a wallet/cash account.
		</div>
	{:else}
		<section class="flex flex-col gap-3">
			<div class="flex flex-wrap items-center justify-between gap-1">
				<h2 class="text-xs font-semibold uppercase tracking-wider opacity-60">
					All Accounts ({allSelectableAccounts.length})
				</h2>
				<span class="text-xs opacity-50">Select an account to view details & transactions</span>
			</div>

			<div class="flex gap-2.5 overflow-x-auto bg-card/80 border rounded-2xl p-2 shadow-sm">
				{#each allSelectableAccounts as acc (acc.id)}
					{@const isSelected = activeAccount?.id === acc.id}
					<button
						type="button"
						onclick={() => selectAccount(acc.id)}
						class="relative flex flex-col justify-between min-w-48 max-w-60 p-3 rounded-xl border text-left transition-colors duration-100 shrink-0 {isSelected
							? 'bg-primary text-primary-foreground border-primary shadow-sm'
							: 'bg-card hover:bg-muted/70'} {acc.isClosed && !isSelected ? 'opacity-60' : ''}"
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
						<div class="flex items-center justify-between gap-2 mt-0.5">
							<span class="text-xs opacity-75 tabular-nums truncate">
								{typeLabel[acc.type] ?? acc.type} · {acc.type === 'credit' ? 'Due ' : ''}₹{(
									acc.balance ?? 0
								).toLocaleString('en-IN')}
							</span>
							{#if acc.type === 'credit' && (acc.balance ?? 0) > 0 && acc.dueDate}
								<span
									class="text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 {isSelected
										? 'bg-primary-foreground/20 text-primary-foreground'
										: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
								>
									Due
								</span>
							{/if}
						</div>
					</button>
				{/each}
			</div>
		</section>

		{#if activeAccount}
			<!-- Selected Account Details -->
			{#if activeAccount.type === 'savings'}
				<div
					class="bg-card rounded-2xl border shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12"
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
									<Badge variant="secondary" class="text-[10px]">Closed</Badge>
								{/if}
								{#if !activeAccount.includeInNetWorth}
									<Badge
										variant="outline"
										class="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400"
									>
										Excluded
									</Badge>
								{/if}
								<div class="ml-auto flex items-center gap-1">
									<Button
										type="button"
										variant="ghost"
										size="icon-xs"
										title="Edit Account"
										onclick={() => activeAccount && openEditAccount(activeAccount)}
									>
										<Icon icon="material-symbols:edit-outline-rounded" class="text-base" />
									</Button>
									<form action="?/delete" method="post" use:enhance>
										<input type="hidden" value={activeAccount.id} name="id" />
										<Button
											variant="ghost"
											size="icon-xs"
											class="text-destructive"
											type="submit"
											title="Remove this Account"
										>
											<Icon icon="material-symbols:delete-outline-rounded" class="text-base" />
										</Button>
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

					<div class="md:col-span-6 p-4 sm:p-5 flex flex-col justify-between gap-2.5 min-w-0">
						{#each [{ name: 'Account Number', value: activeAccount.accountNo }, { name: 'IFSC Code', value: activeAccount.ifsc }, { name: 'Swift BIC', value: activeAccount.swift }, { name: "Holder's Name", value: data.user?.name ?? '' }] as { name, value }}
							<div class="flex gap-2 justify-between items-center text-sm min-w-0">
								<span class="uppercase text-xs font-medium tracking-wider opacity-60 shrink-0">
									{name}
								</span>
								<Button
									variant="ghost"
									size="xs"
									class="font-semibold tabular-nums min-w-0 max-w-[60%]"
									onclick={() => {
										if (value !== null) {
											navigator.clipboard.writeText(value.toString());
											toast.success('Copied to clipboard');
										}
									}}
								>
									<span class="truncate">{value || '—'}</span>
									<Icon
										icon="material-symbols:content-copy-outline-rounded"
										class="opacity-60 shrink-0"
									/>
								</Button>
							</div>
						{/each}

						<Button
							variant="secondary"
							size="sm"
							class="rounded-xl mt-2"
							onclick={() => {
								if (!activeAccount) return;
								navigator.clipboard.writeText(
									`Bank Name: ${activeAccount.institution}\nAccount Number: ${activeAccount.accountNo}\nIFSC Code: ${activeAccount.ifsc ?? ''}\nSwift BIC: ${activeAccount.swift ?? ''}\nHolder's Name: ${data.user?.name ?? ''}`
								);
								toast.success('Copied all details to clipboard');
							}}
						>
							Copy all details
						</Button>
					</div>
				</div>

				{#if activeSavingsStatements.length > 0}
					<div class="bg-card rounded-2xl border shadow-sm overflow-hidden">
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
											<Button
												type="button"
												variant="ghost"
												size="xs"
												class="rounded-lg"
												disabled={openingPdfId === stmt.id}
												onclick={() => openStatementPdf(stmt.id)}
												title={stmt.storageKey ? 'Open saved PDF (R2)' : 'Fetch PDF from Gmail'}
											>
												{#if openingPdfId === stmt.id}
													<Icon icon="mdi:loading" class="animate-spin" />
												{:else}
													<Icon icon="material-symbols:picture-as-pdf-outline" class="text-base" />
												{/if}
												PDF
											</Button>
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
				<div class="bg-card rounded-2xl border shadow-sm overflow-hidden">
					<div class="grid grid-cols-2 sm:grid-cols-5">
						<div class="p-4 sm:p-5 border-b border-r sm:border-b-0">
							<div class="text-xs font-medium opacity-60">Limit</div>
							<div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
								{activeAccount.creditLimit !== null
									? `₹${activeAccount.creditLimit.toLocaleString('en-IN')}`
									: '—'}
							</div>
							<div class="text-xs opacity-50 mt-1">Total credit limit</div>
						</div>
						<div
							class="p-4 sm:p-5 border-b sm:border-b-0 sm:border-r {(activeAccount.balance ?? 0) > 0
								? 'bg-muted/40'
								: ''}"
						>
							<div class="text-xs font-medium opacity-60">Amount Due</div>
							<div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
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
						<div class="p-4 sm:p-5 border-b border-r sm:border-b-0">
							<div class="text-xs font-medium opacity-60">Available</div>
							<div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">
								{activeAccount.availableLimit !== null
									? `₹${activeAccount.availableLimit.toLocaleString('en-IN')}`
									: '—'}
							</div>
							<div class="text-xs opacity-50 mt-1">Available to spend</div>
						</div>
						<div class="p-4 sm:p-5 border-b sm:border-b-0 sm:border-r">
							<div class="text-xs font-medium opacity-60">Utilization</div>
							<div class="text-xl sm:text-2xl font-bold tabular-nums mt-1">{utilPct}%</div>
							<div class="text-xs opacity-50 mt-1">
								{activeAccount.dueDate ? `Due ${formatDate(activeAccount.dueDate)}` : 'Credit used'}
							</div>
						</div>
						<div class="p-4 sm:p-5 flex flex-col justify-between col-span-2 sm:col-span-1">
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
									class="text-xs font-semibold hover:underline opacity-75 whitespace-nowrap"
								>
									Transactions →
								</a>
								<div class="flex items-center gap-1">
									<Button
										type="button"
										variant="ghost"
										size="icon-xs"
										title="Edit Card"
										onclick={() => activeAccount && openEditAccount(activeAccount)}
									>
										<Icon icon="material-symbols:edit-outline-rounded" class="text-base" />
									</Button>
									<form action="?/delete" method="post" use:enhance>
										<input type="hidden" value={activeAccount.id} name="id" />
										<Button
											variant="ghost"
											size="icon-xs"
											class="text-destructive"
											type="submit"
											title="Remove this Card"
										>
											<Icon icon="material-symbols:delete-outline-rounded" class="text-base" />
										</Button>
									</form>
								</div>
							</div>
						</div>
					</div>
				</div>

				{#if activeAccount.balance > 0 || activeAccount.dueDate || activeAccount.statementDate}
					<div class="flex flex-wrap items-center justify-between gap-3 px-1">
						{#if (activeAccount.balance ?? 0) > 0}
							<span
								class="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold shadow-sm"
							>
								<Icon icon="material-symbols:check-circle-outline-rounded" class="text-sm" />
								Statement arrived · ₹{(activeAccount.balance ?? 0).toLocaleString('en-IN')}
								{activeAccount.dueDate ? ` due on ${formatDate(activeAccount.dueDate)}` : ' due'}
							</span>
						{:else}
							<span
								class="inline-flex items-center gap-1.5 rounded-full bg-card border px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-xs"
							>
								<Icon icon="material-symbols:schedule-outline-rounded" class="text-sm" />
								No unpaid statement dues
							</span>
						{/if}
						<div class="hidden sm:block grow h-px bg-border"></div>
						{#if activeAccount.statementDate}
							<span class="text-xs text-muted-foreground">
								Latest statement: <strong class="text-foreground">
									{formatDate(activeAccount.statementDate)}
								</strong>
							</span>
						{/if}
					</div>
				{/if}

				{#if activeCardCycles.length > 0}
					<div class="bg-card rounded-2xl border shadow-sm overflow-hidden">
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
											<Button
												type="submit"
												variant={cycle.paid ? 'secondary' : 'outline'}
												size="xs"
												class="rounded-full px-2.5 {cycle.paid
													? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
													: ''}"
											>
												{cycle.paid ? 'Paid ✓' : 'Mark Paid'}
											</Button>
										</form>
										{#if cycle.storageKey || (cycle.gmailMessageId && cycle.gmailConnectionId)}
											<Button
												type="button"
												variant="ghost"
												size="xs"
												class="rounded-lg"
												disabled={openingPdfId === cycle.id}
												onclick={() => openStatementPdf(cycle.id)}
												title={cycle.storageKey ? 'Open saved PDF (R2)' : 'Fetch PDF from Gmail'}
											>
												{#if openingPdfId === cycle.id}
													<Icon icon="mdi:loading" class="animate-spin" />
												{:else}
													<Icon icon="material-symbols:picture-as-pdf-outline" class="text-base" />
												{/if}
												PDF
											</Button>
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
					class="bg-card rounded-2xl border p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
				>
					<div class="flex items-center gap-3.5 min-w-0">
						<BankLogo institution={activeAccount.institution} sizeClass="w-10 h-10" />
						<div class="min-w-0">
							<div class="flex items-center gap-2">
								<span class="font-bold text-base truncate">
									{activeAccount.nickname || activeAccount.institution}
								</span>
								<Badge variant="secondary" class="text-[10px] uppercase">
									{activeAccount.type}
								</Badge>
								{#if !activeAccount.includeInNetWorth}
									<Badge
										variant="outline"
										class="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400"
									>
										Excluded
									</Badge>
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
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								title="Edit"
								onclick={() => activeAccount && openEditAccount(activeAccount)}
							>
								<Icon icon="material-symbols:edit-outline-rounded" class="text-lg" />
							</Button>
							<form action="?/delete" method="post" use:enhance>
								<input type="hidden" value={activeAccount.id} name="id" />
								<Button
									variant="ghost"
									size="icon-sm"
									class="text-destructive"
									type="submit"
									title="Delete"
								>
									<Icon icon="material-symbols:delete-outline-rounded" class="text-lg" />
								</Button>
							</form>
						</div>
					</div>
				</div>
			{/if}

			<!-- Recent Transactions for the selected account (max 5 per page, truncated) -->
			<div class="bg-card rounded-2xl border shadow-sm overflow-hidden">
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
							<span
								class="font-semibold {activeAccountNet > 0
									? 'text-emerald-600 dark:text-emerald-400'
									: ''}"
							>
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
							class="font-semibold hover:underline opacity-75"
						>
							View all →
						</a>
					</div>
				</div>

				{#if activeAccountTxns.length === 0}
					<p class="p-5 text-sm opacity-60">No transactions recorded for this account yet.</p>
				{:else}
					<!-- Mobile transaction rows -->
					<div class="sm:hidden divide-y">
						{#each paginatedTxns as t (t.id)}
							<a
								href="/transactions?tx={t.id}"
								class="flex items-start justify-between gap-3 px-4 py-3 hover:bg-muted/50 transition-colors"
							>
								<div class="min-w-0">
									<div class="text-sm font-medium truncate">
										{t.merchant || t.notes || 'Transaction'}
									</div>
									<div class="text-[11px] opacity-60 mt-0.5">
										{t.createdAt.toLocaleString('en-IN', {
											month: 'short',
											day: 'numeric',
											year: 'numeric'
										})}
										·
										{t.createdAt.toLocaleString('en-IN', {
											hour: 'numeric',
											minute: '2-digit',
											hour12: true
										})}
									</div>
									{#if t.tag}
										<Badge variant="secondary" class="uppercase text-[10px] tracking-wider mt-1">
											{t.tag}
										</Badge>
									{/if}
								</div>
								<span
									class="text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 {t.amount > 0
										? 'text-emerald-600 dark:text-emerald-400'
										: ''}"
								>
									{t.amount > 0 ? '+' : '-'}₹{Math.abs(t.amount).toLocaleString('en-IN', {
										maximumFractionDigits: Math.abs(t.amount) % 1 === 0 ? 0 : 2
									})}
								</span>
							</a>
						{/each}
					</div>

					<!-- Desktop table -->
					<div class="hidden sm:block">
						<Table.Root class="table-fixed">
							<Table.Header class="sr-only">
								<Table.Row>
									<Table.Head class="w-28">Date</Table.Head>
									<Table.Head class="w-28">Amount</Table.Head>
									<Table.Head>Merchant / Notes</Table.Head>
									<Table.Head class="w-28">Tag</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each paginatedTxns as t (t.id)}
									<Table.Row>
										<Table.Cell class="w-28">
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
										</Table.Cell>
										<Table.Cell
											class="w-28 font-semibold text-sm tabular-nums whitespace-nowrap {t.amount > 0
												? 'text-emerald-600 dark:text-emerald-400'
												: ''}"
										>
											{t.amount > 0 ? '+' : '-'}₹{Math.abs(t.amount).toLocaleString('en-IN', {
												maximumFractionDigits: Math.abs(t.amount) % 1 === 0 ? 0 : 2
											})}
										</Table.Cell>
										<Table.Cell class="max-w-0">
											<a href="/transactions?tx={t.id}" class="block hover:underline">
												<div class="text-sm font-medium truncate">
													{t.merchant || t.notes || 'Transaction'}
												</div>
												{#if t.notes && t.notes !== t.merchant}
													<div class="text-xs opacity-50 truncate">{t.notes}</div>
												{/if}
											</a>
										</Table.Cell>
										<Table.Cell class="w-28 text-right">
											{#if t.tag}
												<Badge
													variant="secondary"
													class="uppercase text-[10px] tracking-wider max-w-full truncate"
												>
													{t.tag}
												</Badge>
											{/if}
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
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
								<Button
									type="button"
									variant="ghost"
									size="xs"
									class="rounded-lg"
									disabled={txnPage === 0}
									onclick={() => (txnPage = Math.max(0, txnPage - 1))}
								>
									← Prev
								</Button>

								<span class="px-1.5 font-medium tabular-nums">{txnPage + 1} / {totalTxnPages}</span>

								<Button
									type="button"
									variant="ghost"
									size="xs"
									class="rounded-lg"
									disabled={txnPage >= totalTxnPages - 1}
									onclick={() => (txnPage = Math.min(totalTxnPages - 1, txnPage + 1))}
								>
									Next →
								</Button>
							</div>
						</div>
					{/if}
				{/if}
			</div>
		{/if}
	{/if}
</div>

<!-- Add Wallet / Cash Modal -->
<Dialog.Root bind:open={walletModalOpen}>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>Add Wallet or Cash</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/addWalletOrCash"
			method="post"
			use:enhance={() => {
				return async ({ update }) => {
					await update();
					walletModalOpen = false;
				};
			}}
		>
			<div class="flex flex-col gap-1">
				<Label for="wallet-type" class="text-xs">Type</Label>
				<NativeSelect.Root id="wallet-type" name="type" class="w-full">
					<NativeSelect.Option value="wallet">
						Prepaid Wallet (Amazon Pay, PayTM, etc.)
					</NativeSelect.Option>
					<NativeSelect.Option value="cash">Cash on Hand</NativeSelect.Option>
				</NativeSelect.Root>
			</div>
			<div class="flex flex-col gap-1">
				<Label for="wallet-name" class="text-xs">Name</Label>
				<Input
					id="wallet-name"
					type="text"
					name="nickname"
					placeholder="e.g. Amazon Pay or Wallet Cash"
					required
				/>
			</div>
			<div class="flex flex-col gap-1">
				<Label for="wallet-balance" class="text-xs">Current Balance (₹)</Label>
				<Input id="wallet-balance" type="number" step="0.01" name="balance" value="0" required />
			</div>
			<Button class="mt-1" type="submit">Save</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Edit Account Metadata Modal -->
<Dialog.Root bind:open={editAccountModalOpen}>
	<Dialog.Content class="sm:max-w-sm">
		{#if editingAccount}
			<Dialog.Header>
				<Dialog.Title>Edit {editingAccount.institution}</Dialog.Title>
			</Dialog.Header>
			<form
				class="flex flex-col gap-3"
				action="?/updateAccountMeta"
				method="post"
				use:enhance={() => {
					return async ({ update }) => {
						await update();
						editAccountModalOpen = false;
					};
				}}
			>
				<input type="hidden" name="id" value={editingAccount.id} />

				<div class="flex flex-col gap-1">
					<Label for="edit-nickname" class="text-xs">Nickname</Label>
					<Input
						id="edit-nickname"
						type="text"
						name="nickname"
						value={editingAccount.nickname ?? ''}
						placeholder={editingAccount.cardName || editingAccount.institution}
					/>
				</div>

				<div class="flex flex-col gap-1">
					<Label for="edit-balance" class="text-xs">
						{editingAccount.type === 'credit' ? 'Amount Due (₹)' : 'Balance (₹)'}
					</Label>
					<Input
						id="edit-balance"
						type="number"
						step="0.01"
						name="balance"
						value={editingAccount.balance}
					/>
				</div>

				{#if editingAccount.type === 'credit'}
					<div class="flex flex-col gap-1">
						<Label for="edit-card-name" class="text-xs">Card Name</Label>
						<Input
							id="edit-card-name"
							type="text"
							name="cardName"
							value={editingAccount.cardName ?? ''}
							placeholder="e.g. Millennia, Swiggy, Tata Neu Plus"
						/>
					</div>

					<div class="flex flex-col gap-1">
						<Label for="edit-parent-card" class="text-xs">Add-on of Primary Card (optional)</Label>
						<NativeSelect.Root
							id="edit-parent-card"
							name="parentAccountId"
							class="w-full"
							value={editingAccount.parentAccountId ?? ''}
						>
							<NativeSelect.Option value="">None (Primary Card)</NativeSelect.Option>
							{#each creditCards.filter((c) => c.id !== editingAccount?.id) as card}
								<NativeSelect.Option value={card.id}>
									{card.nickname || card.cardName || card.institution} **{card.accountNo.slice(-4)}
								</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>
				{/if}

				<label class="flex items-center justify-between py-1 cursor-pointer">
					<span class="text-sm">Include in Net Worth & Cash</span>
					<Switch size="sm" bind:checked={editingAccount.includeInNetWorth} />
					<input
						type="hidden"
						name="includeInNetWorth"
						value={String(editingAccount.includeInNetWorth)}
					/>
				</label>

				<label class="flex items-center justify-between py-1 cursor-pointer">
					<span class="text-sm">Mark Account Closed</span>
					<Switch size="sm" bind:checked={editingAccount.isClosed} />
					<input type="hidden" name="isClosed" value={String(editingAccount.isClosed)} />
				</label>

				<div class="flex justify-between gap-2 mt-2">
					<Button
						type="submit"
						formaction="?/delete"
						variant="ghost"
						size="sm"
						class="text-destructive rounded-xl"
					>
						Delete
					</Button>
					<Button size="sm" class="rounded-xl" type="submit">Save Changes</Button>
				</div>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Upload Statement PDF Modal -->
<Dialog.Root bind:open={uploadPdfModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Upload Statement PDF</Dialog.Title>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3"
			action="?/uploadPdf"
			method="post"
			enctype="multipart/form-data"
			use:enhance
		>
			<div class="flex flex-col gap-1">
				<Label for="upload-pdf-file" class="text-xs">Statement PDF</Label>
				<Input id="upload-pdf-file" type="file" name="pdf" accept="application/pdf,.pdf" required />
			</div>

			<div class="flex flex-col gap-1">
				<Label for="upload-dob" class="text-xs">Date of Birth (for statement password)</Label>
				<Input id="upload-dob" type="date" name="dob" bind:value={dob} />
			</div>

			<div class="flex flex-col gap-1">
				<Label for="upload-phone" class="text-xs">
					Mobile / Last 5 Digits (for SBI savings PDFs)
				</Label>
				<Input
					id="upload-phone"
					type="tel"
					name="phone"
					bind:value={phone}
					placeholder="e.g. 9876512345 or 12345"
				/>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="upload-cid" class="text-xs">Customer ID (for HDFC savings PDFs)</Label>
				<Input
					id="upload-cid"
					type="text"
					name="customerId"
					bind:value={customerId}
					placeholder="e.g. 12345678"
				/>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="upload-pw" class="text-xs">Custom PDF Password (optional)</Label>
				<Input
					id="upload-pw"
					type="password"
					name="customPassword"
					bind:value={customPassword}
					placeholder="Leave blank to auto-generate"
				/>
			</div>

			<Button class="mt-1" type="submit">Parse Statement</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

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

<!-- Discover Accounts Modal -->
<Dialog.Root bind:open={discoverModalOpen}>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>
				Discover Accounts {discovery?.connectionEmail ? `(${discovery.connectionEmail})` : ''}
			</Dialog.Title>
		</Dialog.Header>

		{#if discovering}
			<div class="py-8 flex items-center gap-3">
				<Icon icon="mdi:loading" class="text-xl animate-spin" />
				<span>Scanning Gmail for bank & credit card statements...</span>
			</div>
		{:else if discovery}
			<p class="text-xs opacity-70">
				Found {discovery.emailCount} statement PDF email(s) matching <code>{discovery.query}</code>.
			</p>

			{#if discovery.needsDobOrPassword || discovery.lockedSubjects.length > 0}
				<form
					class="bg-muted p-3 rounded-xl flex flex-wrap gap-3 items-end"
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
						<div
							class="w-full text-xs text-amber-800 dark:text-amber-200 bg-amber-500/15 px-2.5 py-1.5 rounded-lg"
						>
							<strong>Password needed for:</strong>
							{discovery.lockedSubjects.join(', ')}
						</div>
					{/if}
					<input type="hidden" name="connectionId" value={discovery.connectionId} />
					<div class="flex flex-col gap-1">
						<Label for="disc-dob" class="text-xs">Date of Birth (for statement passwords)</Label>
						<Input id="disc-dob" type="date" name="dob" class="h-8 rounded-lg" bind:value={dob} />
					</div>
					<div class="flex flex-col gap-1">
						<Label for="disc-phone" class="text-xs">Mobile / Last 5 (SBI)</Label>
						<Input
							id="disc-phone"
							type="tel"
							name="phone"
							class="h-8 rounded-lg"
							bind:value={phone}
							placeholder="Last 5 or full no."
						/>
					</div>
					<div class="flex flex-col gap-1">
						<Label for="disc-cid" class="text-xs">Customer ID (HDFC savings)</Label>
						<Input
							id="disc-cid"
							type="text"
							name="customerId"
							class="h-8 rounded-lg"
							bind:value={customerId}
							placeholder="HDFC Customer ID"
						/>
					</div>
					<div class="flex flex-col gap-1 grow">
						<Label for="disc-pw" class="text-xs">Or Custom PDF Password</Label>
						<Input
							id="disc-pw"
							type="password"
							name="customPassword"
							class="h-8 rounded-lg"
							bind:value={customPassword}
							placeholder="Optional override"
						/>
					</div>
					<Button size="sm" class="rounded-lg" type="submit">Unlock & Scan</Button>
				</form>
			{/if}

			{#if discovery.accounts.length > 0}
				<div class="flex flex-col gap-3 max-h-80 overflow-y-auto">
					{#each discovery.accounts as acc}
						<div
							class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border rounded-xl p-3.5"
						>
							<div class="grow min-w-0">
								<div class="flex flex-wrap items-center gap-2">
									<BankLogo institution={acc.institution} sizeClass="w-5 h-5" />
									<span class="font-semibold">{acc.institution}</span>
									{#if acc.cardName}
										<Badge variant="secondary">{acc.cardName}</Badge>
									{/if}
									<Badge variant="outline">
										{acc.type === 'credit' ? 'Credit Card' : 'Savings Account'}
									</Badge>
									<span class="font-mono text-sm">**** {acc.accountNo.slice(-4)}</span>
									{#if acc.alreadyAdded}
										<Badge variant="secondary" class="bg-sky-500/15 text-sky-700 dark:text-sky-300">
											Already added (will update)
										</Badge>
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
								<Button size="sm" class="rounded-lg" type="submit">
									{acc.alreadyAdded ? 'Review & Update' : 'Review & Add'}
								</Button>
							</form>
						</div>
					{/each}
				</div>

				<div class="flex justify-end gap-2">
					<Button variant="ghost" class="rounded-xl" onclick={() => (discoverModalOpen = false)}>
						Cancel
					</Button>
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
				<div class="text-xs text-destructive bg-destructive/10 p-2 rounded-xl">
					{#each discovery.errors as err}
						<div>{err}</div>
					{/each}
				</div>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
