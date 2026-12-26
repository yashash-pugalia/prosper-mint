<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "#lib/components/ui/button/index.js";

  const notFound = $derived(page.status === 404);
</script>

<svelte:head>
  <title>{page.status} | Prosper Mint</title>
</svelte:head>

<div
  class="flex min-h-[65vh] flex-col items-center justify-center gap-6 px-2 text-center"
>
  <p
    class="flex items-center gap-2 text-8xl font-bold tracking-tighter sm:text-9xl"
    aria-label={String(page.status)}
  >
    {#if notFound}
      <!-- Negative margin evens the gaps: the logo's lower right is empty -->
      4<img src="/logo.png" alt="" class="-mr-3 size-20 sm:-mr-4 sm:size-28" />4
    {:else}
      {page.status}
    {/if}
  </p>
  <div class="flex flex-col gap-2">
    <h1 class="text-2xl font-semibold tracking-tight">
      {notFound ? "Page not found" : "Something went wrong"}
    </h1>
    <p class="text-balance text-muted-foreground">
      {notFound
        ? "The page you're looking for doesn't exist or has moved."
        : "Please try again."}
    </p>
  </div>
  <Button size="lg" href={page.data.user ? "/home" : "/"}>
    <iconify-icon icon="lucide:house"></iconify-icon>
    Go to Home
  </Button>
</div>
