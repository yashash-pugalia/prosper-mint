<script lang="ts" module>
  // slice i gets chart-1..6 by index; legends outside the donut use this too
  export const chartColor = (i: number) => `var(--chart-${(i % 6) + 1})`;
</script>

<script lang="ts" generics="T extends Record<string, any>">
  import { PieChart } from "layerchart";
  import * as Chart from "#lib/components/ui/chart/index.js";
  import { formatInr } from "#lib/index.ts";

  let {
    data,
    labelKey = "label",
    valueKey = "value",
    context = $bindable(undefined),
    onSliceClick,
  }: {
    data: T[];
    labelKey?: keyof T & string;
    valueKey?: keyof T & string;
    context?: any;
    onSliceClick?: (slice: T) => void;
  } = $props();

  const total = $derived(data.reduce((s, d) => s + Number(d[valueKey]), 0));

  const colored = $derived(
    data.map((item, i) => ({
      ...item,
      color: chartColor(i),
      pct: total ? Math.round((Number(item[valueKey]) / total) * 100) : 0,
    })),
  );

  const config = $derived(
    Object.fromEntries(
      colored.map((item) => [
        item[labelKey],
        { label: item[labelKey], color: item.color },
      ]),
    ) satisfies Chart.ChartConfig,
  );
</script>

<Chart.Container {config} class="size-full aspect-square">
  <PieChart
    bind:context
    data={colored}
    key={labelKey}
    label={labelKey}
    value={valueKey}
    c="color"
    innerRadius={0.68}
    cornerRadius={data.length > 1 ? 4 : 0}
    padAngle={data.length > 1 ? 0.03 : 0}
    props={{
      arc: { class: "cursor-pointer transition-opacity duration-150" },
    }}
    onArcClick={(_e, { data: slice }) => {
      if (slice) onSliceClick?.(slice);
    }}
  >
    {#snippet tooltip({ context })}
      <Chart.Tooltip hideLabel>
        {#snippet formatter({ value })}
          {@const row = context.tooltip.data}
          <div
            class="flex flex-1 items-center justify-between gap-4 leading-none"
          >
            <span class="flex items-center gap-1.5 text-muted-foreground">
              <span
                class="size-2 rounded-full shrink-0"
                style="background: {row?.color ?? 'var(--primary)'}"
              ></span>
              {row?.[labelKey] ?? "Spent"}
            </span>
            <span class="font-mono font-medium text-foreground tabular-nums">
              {formatInr(Number(value ?? 0))} ({row?.pct ?? 0}%)
            </span>
          </div>
        {/snippet}
      </Chart.Tooltip>
    {/snippet}
  </PieChart>
</Chart.Container>
