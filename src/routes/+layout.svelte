<script lang="ts">
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { ModeWatcher, mode, setMode, userPrefersMode } from 'mode-watcher';
	import { Toaster } from 'svelte-sonner';
	import 'iconify-icon';
	import './app.css';

	let { data, children } = $props();

	const initial = $derived((data.user?.name?.[0] ?? data.user?.email?.[0] ?? 'U').toUpperCase());

	const navItems = [
		{
			href: '/home',
			routeId: '/(app)/home',
			label: 'Home',
			icon: 'lucide:house'
		},
		{
			href: '/transactions',
			routeId: '/(app)/transactions',
			label: 'Transactions',
			icon: 'lucide:receipt-text'
		},
		{
			href: '/accounts',
			routeId: '/(app)/accounts',
			label: 'Accounts',
			icon: 'lucide:landmark'
		}
	] as const;

	onNavigate((navigation) => {
		if (navigation.shallow && navigation.type === 'goto') return;
		if (!document.startViewTransition) return;

		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});
</script>

<ModeWatcher />
<Toaster theme={mode.current} />

<Tooltip.Provider>
	<div
		class="max-w-screen-xl px-3 sm:px-6 pt-3 sm:pt-4 w-full mx-auto min-h-screen flex flex-col {data.user
			? 'pb-24 md:pb-12'
			: 'pb-12'}"
	>
		<nav class="flex items-center justify-between gap-2 sticky top-3 z-40 mb-4">
			<a
				class="flex items-center gap-2 bg-card/95 backdrop-blur border rounded-2xl px-3.5 py-2 shadow-sm font-semibold tracking-tight shrink-0"
				href={data.user ? '/home' : '/'}
			>
				<img src="/logo.png" alt="" class="w-6 h-6 rounded-full" />
				<span class="text-sm sm:text-base">Prosper Mint</span>
			</a>

			<!-- Desktop navigation -->
			<div class="hidden md:flex items-center gap-2">
				{#if data.user}
					<div
						class="flex items-center gap-1 bg-card/95 backdrop-blur border rounded-2xl p-1.5 shadow-sm"
					>
						{#each navItems as item}
							{@const active = page.route.id === item.routeId}
							<a
								href={item.href}
								class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold uppercase tracking-wider transition-colors"
								class:bg-primary={active}
								class:text-primary-foreground={active}
								class:hover:bg-muted={!active}
								class:opacity-75={!active}
							>
								<iconify-icon icon={item.icon} class="text-base"></iconify-icon>
								{item.label}
							</a>
						{/each}
					</div>

					<a
						href="/profile"
						title="Profile"
						class="rounded-full shrink-0"
						class:ring-2={page.route.id === '/(app)/profile'}
						class:ring-offset-2={page.route.id === '/(app)/profile'}
						class:ring-primary={page.route.id === '/(app)/profile'}
					>
						<Avatar.Root size="lg">
							<Avatar.Fallback>
								{initial}
							</Avatar.Fallback>
						</Avatar.Root>
					</a>
				{:else}
					<a
						href="/login"
						class="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider shadow-sm hover:opacity-90 transition-opacity"
					>
						<iconify-icon icon="lucide:log-in" class="text-base"></iconify-icon>
						Sign In
					</a>
				{/if}
			</div>

			<!-- Mobile right control -->
			<div class="flex md:hidden items-center gap-2">
				{#if data.user}
					<a
						href="/profile"
						title="Profile"
						class="rounded-full shrink-0"
						class:ring-2={page.route.id === '/(app)/profile'}
						class:ring-offset-2={page.route.id === '/(app)/profile'}
						class:ring-primary={page.route.id === '/(app)/profile'}
					>
						<Avatar.Root size="default">
							<Avatar.Fallback>
								{initial}
							</Avatar.Fallback>
						</Avatar.Root>
					</a>
				{:else}
					<a
						href="/login"
						class="flex items-center gap-1.5 bg-primary text-primary-foreground px-3.5 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider shadow-sm"
					>
						<iconify-icon icon="lucide:log-in" class="text-base"></iconify-icon>
						Sign In
					</a>
				{/if}
			</div>
		</nav>

		{#if data.user}
			<!-- Floating bottom navigation bar on mobile (Fold-style) -->
			<div class="md:hidden fixed bottom-3 inset-x-3 z-40 flex justify-center pointer-events-none">
				<div
					class="pointer-events-auto grid grid-flow-col auto-cols-fr gap-1 w-full max-w-sm bg-card/95 backdrop-blur-md border rounded-2xl p-1.5 shadow-lg"
				>
					{#each navItems as item}
						{@const active = page.route.id === item.routeId}
						<a
							href={item.href}
							aria-label={item.label}
							class="flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-semibold tracking-wide transition-colors"
							class:bg-primary={active}
							class:text-primary-foreground={active}
							class:opacity-70={!active}
						>
							<iconify-icon icon={item.icon} class="text-lg"></iconify-icon>
							<span class="truncate max-w-full">{item.label}</span>
						</a>
					{/each}
				</div>
			</div>
		{/if}

		<main class="grow">{@render children?.()}</main>

		<footer
			class="mt-10 bg-card/80 backdrop-blur border rounded-2xl px-4 py-2 flex items-center gap-2 shadow-sm"
		>
			{#each [{ icon: 'mdi:twitter', label: 'Twitter', href: 'https://twitter.com/yashash_pugalia' }, { icon: 'mdi:github', label: 'GitHub', href: 'https://github.com/yashash-pugalia' }, { icon: 'mdi:linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/in/yashash-pugalia/' }] as e}
				<Button variant="ghost" size="icon-sm" href={e.href} aria-label={e.label}>
					<iconify-icon icon={e.icon} class="text-xl"></iconify-icon>
				</Button>
			{/each}

			<div class="flex items-center gap-1 text-xs text-muted-foreground">
				<a class="rounded-md px-2 py-1 hover:text-foreground" href="/privacy">Privacy</a>
				<a class="rounded-md px-2 py-1 hover:text-foreground" href="/terms">Terms</a>
				<span class="hidden sm:inline px-2 py-1 opacity-60">v{__APP_VERSION__}</span>
			</div>

			<div class="flex items-center gap-0.5 rounded-full ml-auto">
				{#each [{ value: 'dark', icon: 'lucide:moon', label: 'Dark theme' }, { value: 'light', icon: 'lucide:sun', label: 'Light theme' }, { value: 'system', icon: 'lucide:monitor', label: 'System theme' }] as opt}
					{@const active = userPrefersMode.current === opt.value}
					<Button
						variant={active ? 'secondary' : 'ghost'}
						size="icon-sm"
						class="rounded-full"
						aria-label={opt.label}
						aria-pressed={active}
						onclick={() => setMode(opt.value as 'dark' | 'light' | 'system')}
					>
						<iconify-icon icon={opt.icon} class="text-lg"></iconify-icon>
					</Button>
				{/each}
			</div>
		</footer>
	</div>
</Tooltip.Provider>
