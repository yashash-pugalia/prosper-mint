<script lang="ts">
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import Icon from '@iconify/svelte';
	import { ModeWatcher, mode, setMode, userPrefersMode } from 'mode-watcher';
	import { onMount } from 'svelte';
	import { Toaster } from 'svelte-sonner';
	import { slide } from 'svelte/transition';
	import './app.css';

	let { data, children } = $props();

	let showNav = $state(true);

	const navItems = [
		{
			href: '/home',
			routeId: '/(app)/home',
			label: 'Home',
			icon: 'material-symbols:home-outline-rounded'
		},
		{
			href: '/transactions',
			routeId: '/(app)/transactions',
			label: 'Transactions',
			icon: 'material-symbols:receipt-long-outline-rounded'
		},
		{
			href: '/accounts',
			routeId: '/(app)/accounts',
			label: 'Accounts',
			icon: 'material-symbols:account-balance-outline-rounded'
		},
		{
			href: '/portfolio',
			routeId: '/(app)/portfolio',
			label: 'Portfolio',
			icon: 'material-symbols:monitoring-rounded'
		}
	] as const;

	onMount(() => {
		const onResize = () => {
			showNav = window.innerWidth > 640;
		};
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	});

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
	<div class="max-w-screen-xl px-4 sm:px-6 pt-4 pb-16 w-full mx-auto min-h-screen flex flex-col">
		<nav class="flex flex-wrap justify-between items-center gap-3 sticky top-3 z-50 mb-4">
			<div class="flex items-center gap-2">
				<a
					class="flex items-center gap-2 bg-card/95 backdrop-blur border rounded-2xl px-3.5 py-2 shadow-sm font-semibold tracking-tight"
					href={data.user ? '/home' : '/'}
				>
					<span
						class="w-6 h-6 rounded-full bg-primary text-primary-foreground grid place-items-center text-xs font-bold"
					>
						P
					</span>
					<span>Prosper Mint</span>
				</a>
			</div>

			<Button
				variant="outline"
				size="icon-sm"
				class="bg-card sm:hidden"
				aria-label="Toggle navigation"
				onclick={() => (showNav = !showNav)}
			>
				<Icon icon="material-symbols:menu-rounded" class="text-xl" />
			</Button>

			{#if showNav}
				<div
					class="flex items-center gap-1.5 w-full sm:w-auto flex-col sm:flex-row"
					transition:slide
				>
					{#if data.user}
						<div
							class="flex flex-wrap items-center gap-1 bg-card/95 backdrop-blur border rounded-2xl p-1.5 shadow-sm w-full sm:w-auto"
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
									<Icon icon={item.icon} class="text-base" />
									{item.label}
								</a>
							{/each}
						</div>

						<a
							href="/profile"
							class="w-10 h-10 rounded-2xl bg-card border shadow-sm grid place-items-center font-semibold text-sm hover:bg-muted transition-colors"
							title="Profile"
							class:ring-2={page.route.id === '/(app)/profile'}
							class:ring-primary={page.route.id === '/(app)/profile'}
						>
							{(data.user.name?.[0] ?? data.user.email?.[0] ?? 'U').toUpperCase()}
						</a>
					{:else}
						<a
							href="/login"
							class="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider shadow-sm"
						>
							<Icon icon="material-symbols:login-rounded" class="text-base" />
							Sign In
						</a>
					{/if}
				</div>
			{/if}
		</nav>

		<main class="grow">{@render children?.()}</main>

		<footer
			class="mt-10 bg-card/80 backdrop-blur border rounded-2xl px-4 py-2 flex items-center gap-2 shadow-sm"
		>
			{#each [{ icon: 'mdi:twitter', label: 'Twitter', href: 'https://twitter.com/yashash_pugalia' }, { icon: 'mdi:github', label: 'GitHub', href: 'https://github.com/yashash-pugalia' }, { icon: 'mdi:linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/in/yashash-pugalia/' }] as e}
				<Button variant="ghost" size="icon-sm" href={e.href} aria-label={e.label}>
					<Icon icon={e.icon} class="text-xl" />
				</Button>
			{/each}

			<div class="flex items-center gap-0.5 rounded-full ml-auto">
				{#each [{ value: 'dark', icon: 'material-symbols:nightlight-outline-rounded', label: 'Dark theme' }, { value: 'light', icon: 'material-symbols:sunny-outline-rounded', label: 'Light theme' }, { value: 'system', icon: 'material-symbols:desktop-windows-outline-rounded', label: 'System theme' }] as opt}
					{@const active = userPrefersMode.current === opt.value}
					<Button
						variant={active ? 'secondary' : 'ghost'}
						size="icon-sm"
						class="rounded-full"
						aria-label={opt.label}
						aria-pressed={active}
						onclick={() => setMode(opt.value as 'dark' | 'light' | 'system')}
					>
						<Icon icon={opt.icon} class="text-lg" />
					</Button>
				{/each}
			</div>
		</footer>
	</div>
</Tooltip.Provider>
