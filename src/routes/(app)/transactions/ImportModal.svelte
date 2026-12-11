<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { untrack } from 'svelte';

	let {
		accounts = [],
		open = $bindable(false)
	}: { accounts?: { id: number; institution: string }[]; open?: boolean } = $props();

	let transactions = $state<{ date: string; notes: string; amount: number; accountId: number }[]>(
		[]
	);
	let selectedAccountId = $state(untrack(() => accounts[0]?.id || 0));
	let csvError = $state('');
	let importStatus = $state<'idle' | 'loading' | 'success' | 'error'>('idle');
	let importMessage = $state('');

	$effect(() => {
		if (!selectedAccountId && accounts[0]?.id) selectedAccountId = accounts[0].id;
	});

	const handleFileChange = async (e: Event) => {
		const input = e.target as HTMLInputElement;
		if (!input.files || input.files.length === 0) return;
		const file = input.files[0];
		const text = await file.text();
		try {
			const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
			if (lines.length < 2) {
				csvError = 'CSV must have at least one data row.';
				return;
			}
			// Find header and trim each header cell
			const header = lines[0].split(',').map((h) => h.trim());
			const idx = {
				date: header.findIndex((h) => h.toLowerCase().startsWith('date')),
				narration: header.findIndex((h) => h.toLowerCase().includes('narration')),
				debit: header.findIndex((h) => h.toLowerCase().includes('debit')),
				credit: header.findIndex((h) => h.toLowerCase().includes('credit'))
			};
			if (Object.values(idx).some((i) => i === -1)) {
				csvError = 'Missing required columns (Date, Narration, Debit Amount, Credit Amount).';
				return;
			}
			transactions = lines.slice(1).map((line) => {
				const cells = line.split(',').map((c) => c.trim());
				const date = cells[idx.date] || '';
				const notes = cells[idx.narration] || '';
				const debit = parseFloat((cells[idx.debit] || '').replace(/,/g, '')) || 0;
				const credit = parseFloat((cells[idx.credit] || '').replace(/,/g, '')) || 0;
				const amount = credit > 0 ? credit : -debit;
				return { date, notes, amount, accountId: selectedAccountId };
			});
			csvError = '';
		} catch (err) {
			csvError = 'Failed to parse CSV rows.';
		}
	};

	const handleAccountChange = (e: Event) => {
		selectedAccountId = Number((e.target as HTMLSelectElement).value);
		transactions = transactions.map((t) => ({ ...t, accountId: selectedAccountId }));
	};

	async function importTransactions() {
		if (!transactions.length) return;
		importStatus = 'loading';
		importMessage = '';
		try {
			const formData = new FormData();
			formData.append('transactions', JSON.stringify(transactions));
			const res = await fetch('?/import', {
				method: 'POST',
				body: formData
			});
			const data = await res.json();
			if (res.ok) {
				importStatus = 'success';
				importMessage = data.message || 'Imported successfully!';
				transactions = [];
			} else {
				importStatus = 'error';
				importMessage = data.message || 'Import failed.';
			}
		} catch (e) {
			importStatus = 'error';
			importMessage = 'Import failed.';
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Bulk Import Bank Transactions</Dialog.Title>
		</Dialog.Header>

		<div class="flex flex-col gap-3">
			<Alert.Root>
				<Alert.Description>
					<strong>Note:</strong> Currently only HDFC Bank statement is supported (comma-delimited CSV).
				</Alert.Description>
			</Alert.Root>

			<Input type="file" class="w-full rounded-xl" accept=".csv,.txt" onchange={handleFileChange} />

			{#if accounts.length > 0}
				<div class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
					<Label for="import-account" class="text-xs shrink-0">Select Account:</Label>
					<NativeSelect.Root
						id="import-account"
						class="w-full sm:w-auto rounded-xl"
						bind:value={selectedAccountId}
						onchange={handleAccountChange}
					>
						{#each accounts as account}
							<NativeSelect.Option value={account.id}>
								{account.institution}
							</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</div>
			{/if}

			{#if csvError}
				<div class="text-sm text-destructive">{csvError}</div>
			{/if}

			{#if transactions.length > 0}
				<div class="overflow-x-auto max-h-64 rounded-md border">
					<Table.Root class="text-xs">
						<Table.Header>
							<Table.Row>
								<Table.Head>Date</Table.Head>
								<Table.Head>Notes</Table.Head>
								<Table.Head>Amount</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each transactions as t, i}
								<Table.Row class={i % 2 === 1 ? 'bg-muted/40' : ''}>
									<Table.Cell>{t.date}</Table.Cell>
									<Table.Cell>{t.notes}</Table.Cell>
									<Table.Cell class="tabular-nums">{t.amount}</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
				<Button
					class="w-fit self-end"
					onclick={importTransactions}
					disabled={importStatus === 'loading'}
				>
					{importStatus === 'loading'
						? 'Importing...'
						: `Import ${transactions.length} Transactions`}
				</Button>
			{/if}

			{#if importStatus === 'success'}
				<div class="text-sm text-emerald-600 dark:text-emerald-400">{importMessage}</div>
			{:else if importStatus === 'error'}
				<div class="text-sm text-destructive">{importMessage}</div>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
