<script lang="ts">
  import { enhance } from "$app/forms";
  import { toast } from "svelte-sonner";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Separator } from "#lib/components/ui/separator/index.js";

  let { data, form } = $props();

  let email = $state("");
  let otpSent = $state(false);

  $effect(() => {
    if (form?.message) toast(form.message);
  });
  $effect(() => {
    if (form?.email) email = form.email;
  });
  $effect(() => {
    if (typeof form?.otpSent === "boolean") otpSent = form.otpSent;
  });
</script>

<div class="flex items-center justify-center py-8 sm:py-12 lg:py-20 px-1">
  <div
    class="flex flex-col lg:flex-row-reverse items-center gap-8 lg:gap-10 max-w-4xl w-full"
  >
    <div class="text-center lg:text-left flex-1">
      <h1 class="text-3xl sm:text-5xl font-bold tracking-tight">Login now!</h1>
      <p class="py-4 sm:py-6 text-sm sm:text-base text-muted-foreground">
        Seamlessly monitor your financial world with Prosper Mint, a dynamic
        personal finance tracking marvel. It transforms chaos into clarity,
        effortlessly handling accounts, expenses, and cash flow. Unlock insights
        into your financial well-being and embark on a journey of smart
        financial habits.
      </p>
    </div>

    <Card.Root class="w-full max-w-sm shrink-0 shadow-xl">
      <Card.Content class="flex flex-col gap-3">
        {#if data.user}
          <form action="/logout" method="get">
            <Button type="submit" class="w-full">Sign out</Button>
          </form>
        {:else}
          {#if !otpSent}
            <form
              class="flex flex-col gap-3"
              action="?/sendOtp"
              method="post"
              use:enhance
            >
              <div class="flex flex-col gap-1.5">
                <Label for="login-email">Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  name="email"
                  placeholder="you@example.com"
                  bind:value={email}
                  required
                />
              </div>
              <Button type="submit" class="w-full">Send One-Time Code</Button>
            </form>
          {:else}
            <form
              class="flex flex-col gap-3"
              action="?/verifyOtp"
              method="post"
              use:enhance
            >
              <input type="hidden" name="email" value={email} />
              <div
                class="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5"
              >
                <span>
                  Code sent to <strong class="text-foreground">{email}</strong>
                </span>
                {#if form?.devCode}
                  <Badge variant="secondary">Dev: {form.devCode}</Badge>
                {/if}
              </div>
              <div class="flex flex-col gap-1.5">
                <Label for="login-code">6-Digit Code</Label>
                <Input
                  id="login-code"
                  type="text"
                  name="code"
                  inputmode="numeric"
                  maxlength={6}
                  class="font-mono"
                  placeholder="123456"
                  required
                />
              </div>
              <Button type="submit" class="w-full">Verify & Sign In</Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onclick={() => (otpSent = false)}
              >
                Use a different email
              </Button>
            </form>
          {/if}

          <div class="relative flex items-center gap-3 my-1">
            <Separator class="flex-1" />
            <span class="text-xs text-muted-foreground">OR</span>
            <Separator class="flex-1" />
          </div>

          <Button variant="outline" href="/login/github" class="w-full">
            <iconify-icon icon="fa6-brands:github"></iconify-icon>
            Continue with GitHub
          </Button>
          <Button variant="outline" href="/login/google" class="w-full">
            <iconify-icon icon="fa6-brands:google"></iconify-icon>
            Continue with Google
          </Button>
        {/if}
      </Card.Content>
    </Card.Root>
  </div>
</div>
