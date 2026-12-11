<script lang="ts">
	import { enhance } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		formatRecurringShortDate,
		normalizeRecurringMerchant,
		type DiscoveredRecurring
	} from '#lib/recurring.ts';
	import Icon from '@iconify/svelte';
	import { toast } from 'svelte-sonner';

	export interface SavedRecurringItem {
		id: number;
		merchant: string;
		amount: number;
		cadence: 'Monthly' | 'Periodic';
		nextDueDate: string;
		tag: string | null;
	}

	let {
		open = $bindable(false),
		recurring,
		candidates = $bindable<DiscoveredRecurring[] | null>(null)
	}: {
		open: boolean;
		recurring: SavedRecurringItem[];
		candidates?: DiscoveredRecurring[] | null;
	} = $props();

	let discovering = $state(false);
	let addingMerchant = $state<string | null>(null);
	let deletingId = $state<number | null>(null);
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Recurring Expenses</Dialog.Title>
			<Dialog.Description class="text-xs">
				Track repeated bills & subscriptions, or scan transactions to discover new ones.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-4 min-w-0">
			<!-- Discover Trigger -->
			<form
				action="?/discoverRecurring"
				method="post"
				class="min-w-0"
				use:enhance={() => {
					discovering = true;
					return async ({ result }) => {
						discovering = false;
						if (result.type === 'success') {
							candidates =
								(result.data as { discovered?: DiscoveredRecurring[] } | undefined)?.discovered ??
								[];
						} else if (result.type === 'failure') {
							toast(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to scan transactions.'
							);
						}
					};
				}}
			>
				<Button
					variant="outline"
					size="sm"
					type="submit"
					disabled={discovering}
					class="w-full rounded-xl"
				>
					<Icon
						icon={discovering
							? 'material-symbols:progress-activity'
							: 'material-symbols:auto-awesome-outline-rounded'}
						class={discovering ? 'animate-spin' : ''}
					/>
					{discovering
						? 'Scanning transactions...'
						: candidates === null
							? 'Discover Recurring from Transactions'
							: 'Re-scan Transactions'}
				</Button>
			</form>

			<!-- Discovered Candidates -->
			{#if candidates !== null}
				<div class="flex flex-col gap-1.5 min-w-0">
					<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
						Discovered ({candidates.length})
					</span>
					{#if candidates.length === 0}
						<div class="border rounded-xl p-4 text-center text-xs opacity-60">
							No new recurring expenses found in your transactions.
						</div>
					{:else}
						<div class="divide-y border rounded-xl max-h-56 overflow-y-auto min-w-0">
							{#each candidates as rec (normalizeRecurringMerchant(rec.merchant))}
								<div class="p-3 flex items-center justify-between gap-3 text-sm min-w-0">
									<div class="min-w-0 flex-1">
										<div class="flex items-center gap-1.5 min-w-0">
											<span class="font-medium truncate">{rec.merchant}</span>
											{#if rec.tag}
												<Badge variant="secondary" class="text-[10px] px-1.5 py-0 h-4 shrink-0">
													{rec.tag}
												</Badge>
											{/if}
										</div>
										<div class="text-xs opacity-60 truncate">
											{rec.cadence} · {rec.count}x · Next ~{formatRecurringShortDate(
												rec.nextDueDate
											)}
										</div>
									</div>
									<div class="flex items-center gap-2 shrink-0">
										<span class="font-semibold tabular-nums">
											₹{rec.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
										</span>
										<form
											action="?/addRecurring"
											method="post"
											use:enhance={() => {
												addingMerchant = rec.merchant;
												return async ({ update, result }) => {
													addingMerchant = null;
													await update();
													if (result.type === 'success' && candidates) {
														const target = normalizeRecurringMerchant(rec.merchant);
														candidates = candidates.filter(
															(c) => normalizeRecurringMerchant(c.merchant) !== target
														);
													}
												};
											}}
										>
											<input type="hidden" name="merchant" value={rec.merchant} />
											<input type="hidden" name="amount" value={rec.amount} />
											<input type="hidden" name="cadence" value={rec.cadence} />
											<input type="hidden" name="nextDueDate" value={rec.nextDueDate} />
											<input type="hidden" name="tag" value={rec.tag ?? ''} />
											<Button
												size="xs"
												class="rounded-lg"
												type="submit"
												disabled={addingMerchant === rec.merchant}
											>
												<Icon icon="material-symbols:add-rounded" class="text-sm" />
												Add
											</Button>
										</form>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			<!-- Saved Recurring -->
			<div class="flex flex-col gap-1.5 min-w-0">
				<span class="text-xs font-semibold uppercase tracking-wider opacity-60">
					Saved ({recurring.length})
				</span>
				{#if recurring.length === 0}
					<div class="border rounded-xl p-4 text-center text-xs opacity-60">
						No recurring expenses saved yet.
					</div>
				{:else}
					<div class="divide-y border rounded-xl max-h-56 overflow-y-auto min-w-0">
						{#each recurring as rec (rec.id)}
							<div class="p-3 flex items-center justify-between gap-3 text-sm min-w-0">
								<div class="min-w-0 flex-1">
									<div class="font-medium truncate">{rec.merchant}</div>
									<div class="text-xs opacity-60 truncate">
										{rec.cadence} · Next ~{formatRecurringShortDate(rec.nextDueDate)}
									</div>
								</div>
								<div class="flex items-center gap-2 shrink-0">
									<span class="font-semibold tabular-nums">
										₹{rec.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
									</span>
									<form
										action="?/deleteRecurring"
										method="post"
										use:enhance={() => {
											deletingId = rec.id;
											return async ({ update }) => {
												deletingId = null;
												await update();
											};
										}}
									>
										<input type="hidden" name="id" value={rec.id} />
										<Button
											variant="ghost"
											size="xs"
											class="text-destructive rounded-lg"
											type="submit"
											disabled={deletingId === rec.id}
										>
											Remove
										</Button>
									</form>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<Dialog.Footer>
			<Button variant="outline" class="rounded-xl w-full sm:w-auto" onclick={() => (open = false)}>
				Done
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
