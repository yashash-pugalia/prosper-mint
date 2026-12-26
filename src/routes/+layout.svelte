<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import "iconify-icon";
  import { ModeWatcher, mode } from "mode-watcher";
  import { Toaster } from "svelte-sonner";
  import * as Avatar from "#lib/components/ui/avatar/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import "./app.css";

  let { data, children } = $props();

  const initial = $derived(
    (data.user?.name?.[0] ?? data.user?.email?.[0] ?? "U").toUpperCase(),
  );

  const navItems = [
    {
      href: "/home",
      routeId: "/(app)/home",
      label: "Home",
      icon: "lucide:house",
    },
    {
      href: "/transactions",
      routeId: "/(app)/transactions",
      label: "Transactions",
      icon: "lucide:receipt-text",
    },
    {
      href: "/accounts",
      routeId: "/(app)/accounts",
      label: "Accounts",
      icon: "lucide:landmark",
    },
  ] as const;

  onNavigate((navigation) => {
    if (navigation.shallow && navigation.type === "goto") return;
    if (!document.startViewTransition) return;

    return new Promise((resolve) => {
      document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
    });
  });
</script>

<!-- Hex of the body background in app.css; update both together -->
<ModeWatcher themeColors={{ light: "#fafafa", dark: "#161616" }} />
<Toaster theme={mode.current} />

<Tooltip.Provider>
  <div
    class="max-w-screen-xl px-3 sm:px-6 py-3 sm:py-4 w-full mx-auto min-h-screen flex flex-col {data.user
      ? 'max-sm:pb-20'
      : ''}"
  >
    <nav class="flex items-center justify-between gap-2 mb-4">
      <a
        class="flex items-center gap-2 bg-card/95 backdrop-blur border rounded-xl px-3.5 py-2 shadow-sm font-semibold tracking-tight shrink-0"
        href={data.user ? "/home" : "/"}
      >
        <img src="/logo.png" alt="" class="w-6 h-6" />
        <span class="text-sm sm:text-base">Prosper Mint</span>
      </a>

      <!-- Desktop navigation -->
      <div class="hidden sm:flex items-center gap-2">
        {#if data.user}
          <div
            class="flex items-center gap-1 bg-card/95 backdrop-blur border rounded-xl p-1.5 shadow-sm"
          >
            {#each navItems as item}
              {@const active = page.route.id === item.routeId}
              <Button
                href={item.href}
                size="sm"
                variant={active ? "default" : "ghost"}
                class="uppercase"
              >
                <iconify-icon icon={item.icon}></iconify-icon>
                {item.label}
              </Button>
            {/each}
          </div>

          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}<a
                  {...props}
                  href="/profile"
                  class="rounded-full shrink-0"
                  class:ring-2={page.route.id === "/(app)/profile"}
                  class:ring-offset-2={page.route.id === "/(app)/profile"}
                  class:ring-primary={page.route.id === "/(app)/profile"}
                >
                  <Avatar.Root size="lg">
                    <Avatar.Fallback>
                      {initial}
                    </Avatar.Fallback>
                  </Avatar.Root>
                </a>{/snippet}
            </Tooltip.Trigger><Tooltip.Content>Profile</Tooltip.Content>
          </Tooltip.Root>
        {:else if page.url.pathname !== "/login"}
          <Button href="/login" size="sm">
            <iconify-icon icon="lucide:log-in"></iconify-icon>
            Sign In
          </Button>
        {/if}
      </div>

      <!-- Mobile right control -->
      <div class="flex sm:hidden items-center gap-2">
        {#if data.user}
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}<a
                  {...props}
                  href="/profile"
                  class="rounded-full shrink-0"
                  class:ring-2={page.route.id === "/(app)/profile"}
                  class:ring-offset-2={page.route.id === "/(app)/profile"}
                  class:ring-primary={page.route.id === "/(app)/profile"}
                >
                  <Avatar.Root size="default">
                    <Avatar.Fallback>
                      {initial}
                    </Avatar.Fallback>
                  </Avatar.Root>
                </a>{/snippet}
            </Tooltip.Trigger><Tooltip.Content>Profile</Tooltip.Content>
          </Tooltip.Root>
        {:else if page.url.pathname !== "/login"}
          <Button href="/login" size="sm">
            <iconify-icon icon="lucide:log-in"></iconify-icon>
            Sign In
          </Button>
        {/if}
      </div>
    </nav>

    {#if data.user}
      <!-- Floating bottom navigation bar on mobile -->
      <div
        class="sm:hidden fixed bottom-4 inset-x-4 z-40 flex bg-card/95 backdrop-blur-md border rounded-xl p-1.5 shadow-lg"
      >
        {#each navItems as item}
          {@const active = page.route.id === item.routeId}
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  href={item.href}
                  size="icon-lg"
                  variant={active ? "default" : "ghost"}
                  aria-label={item.label}
                  class="flex-1"
                >
                  <iconify-icon icon={item.icon} class="text-xl"></iconify-icon>
                </Button>
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content>{item.label}</Tooltip.Content>
          </Tooltip.Root>
        {/each}
      </div>
    {/if}

    <main class="grow">{@render children?.()}</main>
  </div>
</Tooltip.Provider>
