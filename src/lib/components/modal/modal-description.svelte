<script lang="ts">
  import type { ComponentProps } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { isMobile } from "./is-mobile.svelte.js";

  let { children, ...restProps }: ComponentProps<typeof Dialog.Description> =
    $props();
</script>

{#if isMobile.current}
  <Sheet.Description {...restProps}>
    {@render children?.()}
  </Sheet.Description>
{:else}
  <Dialog.Description {...restProps}>
    {@render children?.()}
  </Dialog.Description>
{/if}
