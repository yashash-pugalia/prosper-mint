<script lang="ts">
  import type { ComponentProps } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { cn } from "#lib/utils.js";
  import { isMobile } from "./is-mobile.svelte.js";

  let {
    class: className,
    children,
    ...restProps
  }: ComponentProps<typeof Dialog.Content> = $props();
</script>

{#if isMobile.current}
  <Sheet.Content
    side="bottom"
    class={cn(
      "max-h-[88dvh] overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]",
      className,
    )}
    {...restProps}
  >
    {@render children?.()}
  </Sheet.Content>
{:else}
  <Dialog.Content class={className} {...restProps}>
    {@render children?.()}
  </Dialog.Content>
{/if}
