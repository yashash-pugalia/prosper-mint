<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    class: className,
    children,
    ...restProps
  }: HTMLAttributes<HTMLDivElement> = $props();
</script>

<!-- The only part that scrolls; the negative margin keeps focus rings unclipped and the scrollbar off the content. -->
<div
  class={cn(
    "-mx-3 -my-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-3 py-1",
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</div>
