<script lang="ts">
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { Toaster } from 'svelte-sonner';
	import { slide } from 'svelte/transition';
	import { themeChange } from 'theme-change';
	import './app.css';

	let { data, children } = $props();

	let showNav = $state(true);
	let theme = $state<'system' | 'dark' | 'light'>('system');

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
		window.addEventListener('resize', () => {
			showNav = window.innerWidth > 640;
		});

		themeChange(false);
		let tl = localStorage.getItem('theme') as '' | 'light' | 'dark' | null;
		if (tl) theme = tl;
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

<Toaster {theme} />

<div class="max-w-screen-xl px-4 sm:px-6 pt-4 pb-16 w-full mx-auto min-h-screen flex flex-col">
	<nav class="flex flex-wrap justify-between items-center gap-3 sticky top-3 z-50 mb-4">
		<div class="flex items-center gap-2">
			<a
				class="flex items-center gap-2 bg-base-100/95 backdrop-blur border rounded-2xl px-3.5 py-2 shadow-sm font-semibold tracking-tight"
				href={data.user ? '/home' : '/'}
			>
				<span
					class="w-6 h-6 rounded-full bg-neutral text-neutral-content grid place-items-center text-xs font-bold"
				>
					P
				</span>
				<span>Prosper Mint</span>
			</a>
		</div>

		<button onclick={() => (showNav = !showNav)} class="btn btn-sm bg-base-100 border sm:hidden">
			<Icon icon="material-symbols:menu-rounded" class="text-xl" />
		</button>

		{#if showNav}
			<div class="flex items-center gap-1.5 w-full sm:w-auto flex-col sm:flex-row" transition:slide>
				{#if data.user}
					<div
						class="flex flex-wrap items-center gap-1 bg-base-100/95 backdrop-blur border rounded-2xl p-1.5 shadow-sm w-full sm:w-auto"
					>
						{#each navItems as item}
							{@const active = page.route.id === item.routeId}
							<a
								href={item.href}
								class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold uppercase tracking-wider transition-colors"
								class:bg-neutral={active}
								class:text-neutral-content={active}
								class:hover:bg-base-200={!active}
								class:opacity-75={!active}
							>
								<Icon icon={item.icon} class="text-base" />
								{item.label}
							</a>
						{/each}
					</div>

					<a
						href="/profile"
						class="w-10 h-10 rounded-2xl bg-base-100 border shadow-sm grid place-items-center font-semibold text-sm hover:bg-base-200 transition-colors"
						title="Profile"
						class:ring-2={page.route.id === '/(app)/profile'}
						class:ring-neutral={page.route.id === '/(app)/profile'}
					>
						{(data.user.name?.[0] ?? data.user.email?.[0] ?? 'U').toUpperCase()}
					</a>
				{:else}
					<a
						href="/login"
						class="flex items-center gap-1.5 bg-neutral text-neutral-content px-4 py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider shadow-sm"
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
		class="mt-10 bg-base-100/80 backdrop-blur border rounded-2xl px-4 py-2 flex items-center gap-2 shadow-sm"
	>
		{#each [{ icon: 'mdi:twitter', href: 'https://twitter.com/yashash_pugalia' }, { icon: 'mdi:github', href: 'https://github.com/yashash-pugalia' }, { icon: 'mdi:linkedin', href: 'https://www.linkedin.com/in/yashash-pugalia/' }] as e}
			<a class="btn btn-sm btn-square btn-ghost" href={e.href}>
				<Icon icon={e.icon} class="text-xl" />
			</a>
		{/each}

		<div class="flex rounded-full ml-auto">
			<button
				class="btn btn-sm btn-circle btn-ghost"
				data-set-theme="dark"
				data-act-class="btn-active"
			>
				<Icon icon="material-symbols:nightlight-outline-rounded" class="text-lg" />
			</button>
			<button
				class="btn btn-sm btn-circle btn-ghost"
				data-set-theme="light"
				data-act-class="btn-active"
			>
				<Icon icon="material-symbols:sunny-outline-rounded" class="text-lg" />
			</button>
			<button class="btn btn-sm btn-circle btn-ghost" data-set-theme="" data-act-class="btn-active">
				<Icon icon="material-symbols:desktop-windows-outline-rounded" class="text-lg" />
			</button>

			<button class="btn-active hidden">so svelte doesn't remove btn-active css</button>
		</div>
	</footer>
</div>
