<script lang="ts" generics="T extends Record<string, any> & { label: string }">
	import * as Chart from '#lib/components/ui/chart/index.js';
	import { Area, AreaChart, LinearGradient } from 'layerchart';

	let {
		data,
		yKey,
		seriesLabel,
		fractionDigits = 0,
		hovered = $bindable(null),
		class: className = 'h-36 w-full aspect-auto'
	}: {
		data: T[];
		yKey: keyof T & string;
		seriesLabel: string;
		fractionDigits?: number;
		hovered?: T | null;
		class?: string;
	} = $props();

	let chartCtx = $state<any>(undefined);

	$effect(() => {
		hovered = chartCtx?.tooltip?.data ?? null;
	});

	const chartPoints = $derived.by(() => {
		if (data.length === 0) return [];
		const base = data.length === 1 ? [data[0], data[0]] : data;
		return base.map((item, idx) => ({ ...item, idx }));
	});

	const yDomain = $derived.by((): [number, number] => {
		if (chartPoints.length === 0) return [0, 1];
		const vals = chartPoints.map((p) => Number(p[yKey] ?? 0));
		const minVal = Math.min(...vals);
		const maxVal = Math.max(...vals);
		if (maxVal === minVal) {
			const pad = Math.max(Math.abs(maxVal) * 0.1, 1);
			return [minVal - pad, maxVal + pad];
		}
		const span = maxVal - minVal;
		return [minVal - span * 0.15, maxVal + span * 0.15];
	});

	const chartConfig = $derived({
		series: {
			label: seriesLabel,
			theme: { light: '#16a34a', dark: '#22c55e' }
		}
	} satisfies Chart.ChartConfig);

	const formatSignedInr = (val: number) =>
		`${val < 0 ? '-' : ''}₹${Math.abs(val).toLocaleString('en-IN', {
			maximumFractionDigits: fractionDigits
		})}`;
</script>

<Chart.Container config={chartConfig} class={className}>
	<AreaChart
		bind:context={chartCtx}
		data={chartPoints}
		x="idx"
		y={yKey}
		{yDomain}
		yBaseline={null}
		yNice={false}
		series={[
			{
				key: 'series',
				label: seriesLabel,
				value: yKey,
				color: 'var(--color-series)'
			}
		]}
		axis={false}
		grid={false}
		rule={false}
		padding={{ top: 8, right: 0, bottom: 0, left: 0 }}
		points={{ r: 3, class: 'fill-emerald-600 dark:fill-emerald-500 stroke-none opacity-80' }}
		props={{
			highlight: {
				lines: { class: 'stroke-foreground/30 [stroke-dasharray:3_3]' },
				points: { r: 5, class: 'fill-emerald-600 dark:fill-emerald-500 stroke-card stroke-2' }
			}
		}}
	>
		{#snippet marks({ context })}
			{#each context.series.visibleSeries as s (s.key)}
				<LinearGradient
					stops={[
						'color-mix(in srgb, var(--color-series) 45%, transparent)',
						'color-mix(in srgb, var(--color-series) 4%, transparent)'
					]}
					vertical
				>
					{#snippet children({ gradient })}
						<Area seriesKey={s.key} fill={gradient} line={{ stroke: s.color, 'stroke-width': 2 }} />
					{/snippet}
				</LinearGradient>
			{/each}
		{/snippet}
		{#snippet tooltip({ context })}
			<Chart.Tooltip labelFormatter={() => String(context.tooltip.data?.label ?? '')}>
				{#snippet formatter({ name, value })}
					<div class="flex flex-1 items-center justify-between gap-4 leading-none">
						<span class="text-muted-foreground">{name}</span>
						<span class="font-mono font-medium text-foreground tabular-nums">
							{formatSignedInr(Number(value ?? 0))}
						</span>
					</div>
				{/snippet}
			</Chart.Tooltip>
		{/snippet}
	</AreaChart>
</Chart.Container>
