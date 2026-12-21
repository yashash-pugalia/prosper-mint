<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { type WithoutChildrenOrChild, cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: WithoutChildrenOrChild<SelectPrimitive.ScrollDownButtonProps> = $props();
</script>

<SelectPrimitive.ScrollDownButton
  bind:ref
  data-slot="select-scroll-down-button"
  class={cn(
    "bg-popover z-10 flex cursor-default items-center justify-center py-1 [&_iconify-icon:not([class*='size-'])]:size-4",
    className,
  )}
  {...restProps}
>
  <iconify-icon icon="lucide:chevron-down"></iconify-icon>
</SelectPrimitive.ScrollDownButton>
