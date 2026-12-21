<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ComponentProps } from "svelte";
  import { Dialog as DialogPrimitive } from "bits-ui";
  import { Button } from "#lib/components/ui/button/index.js";
  import { type WithoutChildrenOrChild, cn } from "#lib/utils.js";
  import DialogOverlay from "./dialog-overlay.svelte";
  import DialogPortal from "./dialog-portal.svelte";

  let {
    ref = $bindable(null),
    class: className,
    portalProps,
    children,
    showCloseButton = true,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
    portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DialogPortal>>;
    children: Snippet;
    showCloseButton?: boolean;
  } = $props();
</script>

<DialogPortal {...portalProps}>
  <DialogOverlay />
  <DialogPrimitive.Content
    bind:ref
    data-slot="dialog-content"
    class={cn(
      "bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-open:slide-in-from-bottom data-closed:slide-out-to-bottom sm:data-open:slide-in-from-bottom-0 sm:data-closed:slide-out-to-bottom-0 sm:data-closed:zoom-out-95 sm:data-open:zoom-in-95 ring-foreground/10 grid w-full max-w-full max-h-[88dvh] overflow-y-auto gap-4 sm:gap-5 rounded-t-3xl rounded-b-none sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 text-sm ring-1 duration-200 sm:duration-150 fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 z-50 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:max-w-md outline-none shadow-2xl",
      className,
    )}
    {...restProps}
  >
    <div
      class="sm:hidden mx-auto -mt-2 mb-0.5 h-1.5 w-10 rounded-full bg-muted-foreground/25 shrink-0"
    ></div>
    {@render children?.()}
    {#if showCloseButton}
      <DialogPrimitive.Close data-slot="dialog-close">
        {#snippet child({ props })}
          <Button
            variant="ghost"
            class="absolute top-4 right-4"
            size="icon-sm"
            {...props}
          >
            <iconify-icon icon="lucide:x"></iconify-icon>
            <span class="sr-only">Close</span>
          </Button>
        {/snippet}
      </DialogPrimitive.Close>
    {/if}
  </DialogPrimitive.Content>
</DialogPortal>
