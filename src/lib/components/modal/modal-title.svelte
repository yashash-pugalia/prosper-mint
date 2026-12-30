<script lang="ts">
  import type { ComponentProps } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { isMobile } from "./is-mobile.svelte.js";

  let { children, ...restProps }: ComponentProps<typeof Dialog.Title> =
    $props();
</script>

{#if isMobile.current}
  <Sheet.Title class="text-base" {...restProps}>
    {@render children?.()}
  </Sheet.Title>
{:else}
  <Dialog.Title class="text-base" {...restProps}>
    {@render children?.()}
  </Dialog.Title>
{/if}
