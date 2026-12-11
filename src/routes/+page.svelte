<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import Icon from '@iconify/svelte';
</script>

<div class="mx-auto w-full">
	<section class="flex flex-col gap-4 items-center text-center py-10 sm:py-16 border-b px-2">
		<h1
			class="text-5xl sm:text-7xl lg:text-8xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500"
		>
			Prosper Mint
		</h1>

		<h2 class="text-2xl sm:text-4xl lg:text-5xl font-semibold tracking-tight">
			Get in charge of your money.
		</h2>

		<p class="text-base sm:text-lg max-w-xl text-muted-foreground">
			Get a clear picture of your finances—bank accounts, credit cards, cash flow, and net worth—so
			you can make better decisions effortlessly.
		</p>

		<div class="flex flex-wrap items-center justify-center gap-3 mt-2">
			<Button size="lg" class="rounded-xl px-6" href={page.data.user ? '/home' : '/login'}>
				{page.data.user ? 'Open Dashboard' : 'Get Started'}
			</Button>
		</div>

		<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl w-full mt-8 text-left">
			<div class="bg-card border rounded-2xl p-4 shadow-sm flex items-start gap-3">
				<Icon
					icon="material-symbols:account-balance-outline-rounded"
					class="text-2xl shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400"
				/>
				<div>
					<div class="font-semibold text-sm">Banks & Cards</div>
					<p class="text-xs text-muted-foreground mt-0.5">
						Sync Gmail statements & alerts automatically with R2 statement storage.
					</p>
				</div>
			</div>
			<div class="bg-card border rounded-2xl p-4 shadow-sm flex items-start gap-3">
				<Icon
					icon="material-symbols:receipt-long-outline-rounded"
					class="text-2xl shrink-0 mt-0.5 text-sky-600 dark:text-sky-400"
				/>
				<div>
					<div class="font-semibold text-sm">Smart Cash Flow</div>
					<p class="text-xs text-muted-foreground mt-0.5">
						Auto-tag merchants, split bills, track recurring expenses, and group refunds.
					</p>
				</div>
			</div>
			<div class="bg-card border rounded-2xl p-4 shadow-sm flex items-start gap-3">
				<Icon
					icon="material-symbols:monitoring-rounded"
					class="text-2xl shrink-0 mt-0.5 text-violet-600 dark:text-violet-400"
				/>
				<div>
					<div class="font-semibold text-sm">Net Worth</div>
					<p class="text-xs text-muted-foreground mt-0.5">
						Monitor liquid cash, stocks, mutual funds, FDs, EPF/NPS, and liabilities.
					</p>
				</div>
			</div>
		</div>
	</section>

	<section class="flex flex-col gap-5 items-center text-center py-10 sm:py-16 px-2">
		<img
			src="/screenshot.png"
			alt="Prosper Mint overview"
			class="w-full max-w-4xl rounded-2xl border shadow-lg"
		/>

		<h2 class="text-xl sm:text-3xl lg:text-4xl font-semibold tracking-tight mt-4">
			Your Passport to Financial Mastery.
		</h2>

		<p class="text-sm sm:text-base text-muted-foreground max-w-2xl">
			Seamlessly monitor your financial world with Prosper Mint. It transforms chaos into clarity,
			effortlessly handling expenses, investments, and cash flow so you can build smarter financial
			habits.
		</p>
	</section>
</div>
