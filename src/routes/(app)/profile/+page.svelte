<script lang="ts">
	import { enhance } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import Icon from '@iconify/svelte';
	import { setMode, userPrefersMode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';

	let { data, form } = $props();

	let editProfileOpen = $state(false);

	$effect(() => {
		if (form?.message) toast(form.message);
	});

	const bankCount = $derived(data.accounts.filter((a) => a.type === 'savings').length);
	const creditCount = $derived(data.accounts.filter((a) => a.type === 'credit').length);
	const walletCashCount = $derived(
		data.accounts.filter((a) => a.type === 'wallet' || a.type === 'cash').length
	);

	const pdfUnlockConfigured = $derived(Boolean(data.user?.dob || data.user?.phone));

	const totalTxns = $derived(data.txnStats.total);
	const taggedPct = $derived(
		totalTxns > 0 ? Math.round((data.txnStats.tagged / totalTxns) * 100) : 0
	);
	const merchantPct = $derived(
		totalTxns > 0 ? Math.round((data.txnStats.withMerchant / totalTxns) * 100) : 0
	);

	const summaryTiles = $derived([
		{
			label: 'Bank Accounts',
			count: bankCount,
			icon: 'material-symbols:account-balance-outline-rounded',
			href: '/accounts?type=savings'
		},
		{
			label: 'Credit Cards',
			count: creditCount,
			icon: 'material-symbols:credit-card-outline',
			href: '/accounts?type=credit'
		},
		{
			label: 'Investments',
			count: data.investmentCount,
			icon: 'material-symbols:monitoring-rounded',
			href: '/portfolio'
		},
		{
			label: 'Wallets & Cash',
			count: walletCashCount,
			icon: 'material-symbols:account-balance-wallet-outline',
			href: '/accounts?type=wallet'
		},
		{
			label: 'Connected Emails',
			count: data.gmailConnections.length,
			icon: 'material-symbols:mail-outline-rounded',
			href: '/accounts'
		},
		{
			label: 'Transaction Groups',
			count: data.groupCount,
			icon: 'material-symbols:folder-outline-rounded',
			href: '/transactions'
		}
	]);

	function cycleTheme() {
		const order = ['system', 'light', 'dark'] as const;
		const current = (userPrefersMode.current ?? 'system') as (typeof order)[number];
		const next = order[(order.indexOf(current) + 1) % order.length];
		setMode(next);
	}
</script>

<div class="max-w-lg mx-auto py-3 sm:py-6 flex flex-col gap-5">
	<!-- Centered Fold-style Profile Header -->
	<div class="flex flex-col items-center text-center gap-2 pt-1">
		<div
			class="w-20 h-20 rounded-full bg-primary text-primary-foreground grid place-items-center font-bold text-2xl shadow-md ring-4 ring-card"
		>
			{(data.user?.name?.[0] ?? data.user?.email?.[0] ?? 'U').toUpperCase()}
		</div>
		<button
			type="button"
			onclick={() => (editProfileOpen = true)}
			class="mt-1 inline-flex items-center gap-1.5 rounded-full bg-card border px-4 py-1.5 text-sm font-semibold shadow-xs hover:bg-muted/70 transition-colors"
		>
			<span>{data.user?.name || 'Set your name'}</span>
			<Icon icon="material-symbols:chevron-right-rounded" class="text-base opacity-60" />
		</button>
		{#if data.user?.email}
			<p class="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
				{data.user.email}
			</p>
		{/if}
	</div>

	<!-- Grouped Settings & Account Actions -->
	<div class="bg-card rounded-2xl border shadow-sm divide-y overflow-hidden">
		<button
			type="button"
			onclick={() => (editProfileOpen = true)}
			class="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
		>
			<div class="flex items-center gap-3 min-w-0">
				<Icon icon="material-symbols:badge-outline-rounded" class="text-xl opacity-75 shrink-0" />
				<div class="min-w-0">
					<div class="text-sm font-medium">Profile</div>
					<div class="text-[11px] text-muted-foreground truncate">
						Complete DOB & mobile to auto-unlock and sync statements
					</div>
				</div>
			</div>
			<div class="flex items-center gap-1.5 shrink-0">
				<Badge
					variant="secondary"
					class={pdfUnlockConfigured
						? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]'
						: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]'}
				>
					{pdfUnlockConfigured ? 'Configured' : 'Setup'}
				</Badge>
				<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45" />
			</div>
		</button>

		<a
			href="/accounts"
			class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
		>
			<div class="flex items-center gap-3 min-w-0">
				<Icon icon="mdi:gmail" class="text-xl opacity-75 shrink-0" />
				<span class="text-sm font-medium">Gmail Sync</span>
			</div>
			<div class="flex items-center gap-1.5 min-w-0">
				<span class="text-xs text-muted-foreground truncate max-w-44">
					{data.gmailConnections[0]?.email ?? 'Not connected'}
				</span>
				<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45 shrink-0" />
			</div>
		</a>

		<button
			type="button"
			onclick={cycleTheme}
			class="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
		>
			<div class="flex items-center gap-3">
				<Icon icon="material-symbols:contrast-rounded" class="text-xl opacity-75 shrink-0" />
				<span class="text-sm font-medium">Appearance</span>
			</div>
			<div class="flex items-center gap-1.5">
				<span class="text-xs text-muted-foreground capitalize">
					{userPrefersMode.current ?? 'system'}
				</span>
				<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45" />
			</div>
		</button>

		<a
			href="/logout"
			class="flex items-center justify-between gap-3 px-4 py-3.5 text-destructive hover:bg-destructive/5 transition-colors"
		>
			<div class="flex items-center gap-3">
				<Icon icon="material-symbols:logout-rounded" class="text-xl shrink-0" />
				<span class="text-sm font-medium">Logout</span>
			</div>
			<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45" />
		</a>
	</div>

	<!-- 2-Column Summary Grid -->
	<div class="grid grid-cols-2 gap-3">
		{#each summaryTiles as tile}
			<a
				href={tile.href}
				class="bg-card rounded-2xl border p-4 shadow-xs hover:bg-muted/50 transition-colors flex flex-col justify-between gap-3"
			>
				<div class="flex items-start justify-between gap-2">
					<div class="w-8 h-8 rounded-xl bg-muted/80 grid place-items-center">
						<Icon icon={tile.icon} class="text-lg opacity-80" />
					</div>
					<span class="text-xl font-bold tabular-nums">{tile.count}</span>
				</div>
				<span class="text-xs font-medium text-muted-foreground">{tile.label}</span>
			</a>
		{/each}
	</div>

	<!-- Statistics Section -->
	<section class="flex flex-col gap-2.5">
		<div class="flex items-center justify-between px-1">
			<h2 class="text-sm font-semibold text-muted-foreground">Statistics</h2>
			<span class="text-[11px] text-muted-foreground tabular-nums">
				{totalTxns} transaction{totalTxns === 1 ? '' : 's'}
			</span>
		</div>

		<div class="bg-card rounded-2xl border shadow-sm divide-y overflow-hidden">
			<a
				href={taggedPct < 100 && totalTxns > 0 ? '/transactions?untagged=1' : '/transactions'}
				class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
			>
				<div class="flex items-center gap-3.5">
					<div
						class="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 grid place-items-center shrink-0"
					>
						<Icon icon="material-symbols:sell-outline-rounded" class="text-xl" />
					</div>
					<div>
						<div class="text-lg font-bold tabular-nums leading-tight">{taggedPct}%</div>
						<div class="text-xs text-muted-foreground">Transactions tagged</div>
					</div>
				</div>
				<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45 shrink-0" />
			</a>

			<a
				href={merchantPct < 100 && totalTxns > 0 ? '/transactions?noMerchant=1' : '/transactions'}
				class="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors"
			>
				<div class="flex items-center gap-3.5">
					<div class="w-10 h-10 rounded-full bg-muted grid place-items-center shrink-0">
						<Icon icon="material-symbols:storefront-outline-rounded" class="text-xl opacity-75" />
					</div>
					<div>
						<div class="text-lg font-bold tabular-nums leading-tight">{merchantPct}%</div>
						<div class="text-xs text-muted-foreground">Transactions have merchants</div>
					</div>
				</div>
				<Icon icon="material-symbols:chevron-right-rounded" class="text-lg opacity-45 shrink-0" />
			</a>
		</div>
	</section>
</div>

<!-- Edit Profile Drawer/Modal -->
<Dialog.Root bind:open={editProfileOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Profile</Dialog.Title>
			<Dialog.Description>
				Completing your name, date of birth, and registered mobile number helps automatically unlock
				and sync password-protected bank and card statements.
			</Dialog.Description>
		</Dialog.Header>
		<form
			class="flex flex-col gap-3.5"
			action="?/update"
			method="post"
			use:enhance={() =>
				async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') editProfileOpen = false;
				}}
		>
			<div class="flex flex-col gap-1">
				<Label for="profile-email" class="text-xs">Email</Label>
				<Input id="profile-email" type="email" value={data.user?.email ?? ''} disabled />
			</div>

			<div class="flex flex-col gap-1">
				<Label for="profile-name" class="text-xs">Name</Label>
				<Input id="profile-name" type="text" name="name" value={data.user?.name ?? ''} required />
			</div>

			<div class="flex flex-col gap-1">
				<Label for="profile-dob" class="text-xs">Date of Birth</Label>
				<Input id="profile-dob" type="date" name="dob" value={data.user?.dob ?? ''} />
				<span class="text-[11px] text-muted-foreground">
					Used to auto-unlock bank & card statement PDFs
				</span>
			</div>

			<div class="flex flex-col gap-1">
				<Label for="profile-phone" class="text-xs">Registered Mobile (or last 5 digits)</Label>
				<Input
					id="profile-phone"
					type="tel"
					name="phone"
					value={data.user?.phone ?? ''}
					placeholder="e.g. 9876512345 or 12345"
				/>
				<span class="text-[11px] text-muted-foreground">
					Used for SBI savings statement PDFs (last 5 digits + DDMMYY)
				</span>
			</div>

			<div class="flex justify-end gap-2 mt-1">
				<Button
					type="button"
					variant="ghost"
					class="rounded-xl"
					onclick={() => (editProfileOpen = false)}
				>
					Cancel
				</Button>
				<Button type="submit" class="rounded-xl">Save Changes</Button>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>
