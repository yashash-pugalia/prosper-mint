<script lang="ts">
	let { institution, sizeClass = 'w-6 h-6' }: { institution: string; sizeClass?: string } =
		$props();

	const pngLogos = new Set([
		'AMERICAN EXPRESS',
		'AU SMALL FINANCE BANK',
		'AXIS BANK',
		'BANK OF BARODA',
		'BANK OF INDIA',
		'BANK OF MAHARASHTRA',
		'CANARA BANK',
		'FEDERAL BANK',
		'HDFC BANK',
		'HSBC',
		'ICICI BANK',
		'IDBI BANK',
		'IDFC FIRST BANK',
		'INDIAN OVERSEAS BANK',
		'INDUSIND BANK',
		'KARNATAKA BANK',
		'KARUR VYSYA BANK',
		'KOTAK MAHINDRA BANK',
		'PUNJAB AND SIND BANK',
		'PUNJAB NATIONAL BANK',
		'RBL BANK',
		'SBM BANK',
		'SLICE SMALL FINANCE BANK',
		'SOUTH INDIAN BANK',
		'STANDARD CHARTERED',
		'STATE BANK OF INDIA',
		'SURYODAY SMALL FINANCE BANK',
		'UCO BANK',
		'UNION BANK OF INDIA',
		'YES BANK'
	]);

	const colors: Record<string, string> = {
		CASH: 'bg-emerald-700 text-white'
	};

	const upper = $derived((institution || '').toUpperCase().trim());
	const hasPng = $derived(pngLogos.has(upper));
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

{#if hasPng}
	<img
		class="{sizeClass} rounded object-contain shrink-0 bg-white"
		src="/bank-logos/{upper}.png"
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
