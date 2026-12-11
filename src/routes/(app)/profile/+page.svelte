<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { toast } from 'svelte-sonner';

	let { data, form } = $props();

	$effect(() => {
		if (form?.message) toast(form.message);
	});
</script>

<div class="max-w-lg mx-auto py-4 sm:py-8">
	<div class="flex items-center gap-3 mb-5">
		<div
			class="w-11 h-11 rounded-2xl bg-primary text-primary-foreground grid place-items-center font-bold text-base shrink-0"
		>
			{(data.user?.name?.[0] ?? data.user?.email?.[0] ?? 'U').toUpperCase()}
		</div>
		<div class="min-w-0">
			<h1 class="text-2xl font-bold tracking-tight">Profile</h1>
			<p class="text-xs text-muted-foreground truncate">
				Account details & statement PDF unlock credentials
			</p>
		</div>
	</div>

	<Card.Root class="rounded-2xl shadow-sm">
		<Card.Content class="p-4 sm:p-6">
			<form
				class="flex flex-col gap-3.5"
				action="?/update"
				method="post"
				use:enhance={() =>
					({ update }) =>
						update({ reset: false })}
			>
				<div class="flex flex-col gap-1.5">
					<Label for="profile-email">Email</Label>
					<Input id="profile-email" type="email" value={data.user?.email ?? ''} disabled />
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="profile-name">Name</Label>
					<Input id="profile-name" type="text" name="name" value={data.user?.name ?? ''} required />
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="profile-dob">Date of Birth</Label>
					<Input id="profile-dob" type="date" name="dob" value={data.user?.dob ?? ''} />
					<span class="text-xs text-muted-foreground">Used to auto-unlock bank statement PDFs</span>
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="profile-phone">Registered Mobile (or last 5 digits)</Label>
					<Input
						id="profile-phone"
						type="tel"
						name="phone"
						value={data.user?.phone ?? ''}
						placeholder="e.g. 9876512345 or 12345"
					/>
					<span class="text-xs text-muted-foreground">
						Used for SBI savings statement PDFs (last 5 digits + DDMMYY)
					</span>
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="profile-cid">Customer ID</Label>
					<Input
						id="profile-cid"
						type="text"
						name="customerId"
						value={data.user?.customerId ?? ''}
						placeholder="e.g. 12345678"
					/>
					<span class="text-xs text-muted-foreground">
						Used for HDFC savings statement PDFs (HDFC credit cards use NAMEDDMM)
					</span>
				</div>

				<div class="flex justify-between items-center mt-2">
					<Button variant="destructive" size="sm" href="/logout">Logout</Button>
					<Button type="submit">Save</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>
</div>
