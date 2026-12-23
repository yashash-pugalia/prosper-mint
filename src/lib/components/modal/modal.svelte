<script lang="ts">
  import type { Snippet } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { isMobile } from "./is-mobile.svelte.js";

  let {
    open = $bindable(false),
    onOpenChange,
    mobileOnly = false,
    children,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    // Never open on desktop (a side panel covers it there).
    mobileOnly?: boolean;
    children: Snippet;
  } = $props();

  const isOpen = $derived(open && (!mobileOnly || isMobile.current));
  const handleChange = (value: boolean) => {
    open = value;
    onOpenChange?.(value);
  };
</script>

{#if isMobile.current}
  <Sheet.Root open={isOpen} onOpenChange={handleChange}>
    {@render children()}
  </Sheet.Root>
{:else}
  <Dialog.Root open={isOpen} onOpenChange={handleChange}>
    {@render children()}
  </Dialog.Root>
{/if}
