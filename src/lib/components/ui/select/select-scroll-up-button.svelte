<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { type WithoutChildrenOrChild, cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: WithoutChildrenOrChild<SelectPrimitive.ScrollUpButtonProps> = $props();
</script>

<SelectPrimitive.ScrollUpButton
  bind:ref
  data-slot="select-scroll-up-button"
  class={cn(
    "bg-popover z-10 flex cursor-default items-center justify-center py-1 [&_iconify-icon:not([class*='size-'])]:size-4",
    className,
  )}
  {...restProps}
>
  <iconify-icon icon="lucide:chevron-up"></iconify-icon>
</SelectPrimitive.ScrollUpButton>
