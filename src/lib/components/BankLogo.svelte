<script lang="ts">
	import { getInstitution } from '#lib/institutions.ts';
	let { institution, sizeClass = 'w-6 h-6' }: { institution: string; sizeClass?: string } =
		$props();

	const colors: Record<string, string> = {
		CASH: 'bg-emerald-700 text-white'
	};

	const upper = $derived((institution || '').toUpperCase().trim());
	const logoSrc = $derived(getInstitution(upper)?.logo);
	const initials = $derived(
		upper
			.replace(/\bBANK\b/g, '')
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((w) => w[0])
			.join('') || 'BK'
	);
</script>

{#if logoSrc}
	<img
		class="{sizeClass} rounded object-contain shrink-0 bg-white"
		src={logoSrc}
		alt={institution}
	/>
{:else}
	<span
		class="{sizeClass} rounded shrink-0 grid place-items-center text-[10px] font-bold tracking-tight {colors[
			upper
		] ?? 'bg-primary text-primary-foreground'}"
		title={institution}
	>
		{initials}
	</span>
{/if}
