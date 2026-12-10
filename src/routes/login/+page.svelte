<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '@iconify/svelte';
	import { toast } from 'svelte-sonner';

	let { data, form } = $props();

	let email = $state('');
	let otpSent = $state(false);

	$effect(() => {
		if (form?.message) toast(form.message);
	});
	$effect(() => {
		if (form?.email) email = form.email;
	});
	$effect(() => {
		if (typeof form?.otpSent === 'boolean') otpSent = form.otpSent;
	});
</script>

<div class="hero mt-32">
	<div class="hero-content flex-col lg:flex-row-reverse">
		<div class="text-center lg:text-left">
			<h1 class="text-5xl font-bold">Login now!</h1>
			<p class="py-6">
				Seamlessly monitor your financial world with Prosper Mint, a dynamic personal finance
				tracking marvel. It transforms chaos into clarity, effortlessly handling expenses,
				investments, and cash flow. Unlock insights into your financial well-being and embark on a
				journey of smart financial habits.
			</p>
		</div>
		<div class="card shrink-0 w-full max-w-sm shadow-2xl bg-base-100">
			<div class="card-body">
				{#if data.user}
					<form action="/logout" method="get">
						<button class="btn btn-primary w-full">Sign out</button>
					</form>
				{:else}
					{#if !otpSent}
						<form class="flex flex-col gap-2" action="?/sendOtp" method="post" use:enhance>
							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">Email</span>
								<input
									type="email"
									name="email"
									class="input w-full"
									placeholder="you@example.com"
									bind:value={email}
									required
								/>
							</label>
							<button class="btn btn-primary" type="submit">Send One-Time Code</button>
						</form>
					{:else}
						<form class="flex flex-col gap-2" action="?/verifyOtp" method="post" use:enhance>
							<input type="hidden" name="email" value={email} />
							<div class="text-xs opacity-75">
								Code sent to <strong>{email}</strong>
								{#if form?.devCode}
									<span class="badge badge-sm badge-info ml-1">Dev: {form.devCode}</span>
								{/if}
							</div>
							<label class="flex flex-col gap-1">
								<span class="text-xs opacity-75">6-Digit Code</span>
								<input
									type="text"
									name="code"
									inputmode="numeric"
									maxlength="6"
									class="input w-full font-mono tracking-widest"
									placeholder="123456"
									required
								/>
							</label>
							<button class="btn btn-primary" type="submit">Verify & Sign In</button>
							<button type="button" class="btn btn-ghost btn-xs" onclick={() => (otpSent = false)}>
								Use a different email
							</button>
						</form>
					{/if}

					<div class="divider text-xs my-1">OR</div>

					<a class="btn btn-outline" href="/login/github">
						<Icon icon="fa6-brands:github" />
						Continue with GitHub
					</a>
					<a class="btn btn-outline" href="/login/google">
						<Icon icon="fa6-brands:google" />
						Continue with Google
					</a>
				{/if}
			</div>
		</div>
	</div>
</div>
