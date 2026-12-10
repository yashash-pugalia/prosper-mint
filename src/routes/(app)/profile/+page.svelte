<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';

	export let data;
	export let form;

	$: if (form?.message) toast(form.message);
</script>

<div class="max-w-md py-6">
	<h1 class="text-2xl font-bold mb-4">Profile</h1>

	<form
		class="flex flex-col gap-3 bg-base-100 border rounded p-4"
		action="?/update"
		method="post"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
	>
		<label class="form-control">
			<span class="label-text">Email</span>
			<input type="email" class="input input-bordered" value={data.user?.email ?? ''} disabled />
		</label>

		<label class="form-control">
			<span class="label-text">Name</span>
			<input
				type="text"
				name="name"
				class="input input-bordered"
				value={data.user?.name ?? ''}
				required
			/>
		</label>

		<label class="form-control">
			<span class="label-text">Date of Birth</span>
			<input type="date" name="dob" class="input input-bordered" value={data.user?.dob ?? ''} />
			<span class="label-text-alt opacity-70">Used to auto-unlock bank statement PDFs</span>
		</label>

		<label class="form-control">
			<span class="label-text">Registered Mobile (or last 5 digits)</span>
			<input
				type="tel"
				name="phone"
				class="input input-bordered"
				value={data.user?.phone ?? ''}
				placeholder="e.g. 9876512345 or 12345"
			/>
			<span class="label-text-alt opacity-70">
				Used for SBI savings statement PDFs (last 5 digits + DDMMYY)
			</span>
		</label>

		<label class="form-control">
			<span class="label-text">Customer ID</span>
			<input
				type="text"
				name="customerId"
				class="input input-bordered"
				value={data.user?.customerId ?? ''}
				placeholder="e.g. 12345678"
			/>
			<span class="label-text-alt opacity-70">
				Used for HDFC savings statement PDFs (HDFC credit cards use NAMEDDMM)
			</span>
		</label>

		<div class="flex justify-between items-center mt-2">
			<a href="/logout" class="btn btn-outline btn-error btn-sm">Logout</a>
			<button class="btn btn-primary" type="submit">Save</button>
		</div>
	</form>
</div>
