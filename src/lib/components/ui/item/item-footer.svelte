<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { type WithElementRef, cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
  bind:this={ref}
  data-slot="item-footer"
  class={cn("gap-2 flex basis-full items-center justify-between", className)}
  {...restProps}
>
  {@render children?.()}
</div>
