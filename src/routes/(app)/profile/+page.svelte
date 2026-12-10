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

<div class="max-w-md py-6">
	<h1 class="text-2xl font-bold mb-4">Profile</h1>

	<Card.Root>
		<Card.Content>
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
