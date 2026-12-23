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
  }: ComponentProps<typeof Dialog.Header> = $props();
</script>

{#if isMobile.current}
  <Sheet.Header class={cn("p-0", className)} {...restProps}>
    {@render children?.()}
  </Sheet.Header>
{:else}
  <Dialog.Header class={className} {...restProps}>
    {@render children?.()}
  </Dialog.Header>
{/if}
