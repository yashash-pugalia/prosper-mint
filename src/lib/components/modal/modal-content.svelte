<script lang="ts">
  import type { ComponentProps } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { cn } from "#lib/utils.js";
  import { isMobile } from "./is-mobile.svelte.js";

  let {
    class: className,
    children,
    disableClosing = false,
    ...restProps
  }: ComponentProps<typeof Dialog.Content> & {
    // No X, Escape or outside click, e.g. while a submit is in flight.
    disableClosing?: boolean;
  } = $props();

  const closingProps = $derived(
    disableClosing
      ? ({
          showCloseButton: false,
          escapeKeydownBehavior: "ignore",
          interactOutsideBehavior: "ignore",
        } as const)
      : {},
  );
</script>

{#if isMobile.current}
  <Sheet.Content
    side="bottom"
    class={cn(
      "max-h-[88dvh] overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]",
      className,
    )}
    {...restProps}
    {...closingProps}
  >
    {@render children?.()}
  </Sheet.Content>
{:else}
  <Dialog.Content
    class={cn("flex max-h-[88dvh] flex-col overflow-y-auto", className)}
    {...restProps}
    {...closingProps}
  >
    {@render children?.()}
  </Dialog.Content>
{/if}
