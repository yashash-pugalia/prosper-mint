<script lang="ts">
  import { type SubmitFunction, enhance } from "$app/forms";
  import { REGEXP_ONLY_DIGITS } from "bits-ui";
  import { toast } from "svelte-sonner";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import * as InputOTP from "#lib/components/ui/input-otp/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Separator } from "#lib/components/ui/separator/index.js";

  let { data, form } = $props();

  let email = $state("");
  let otpSent = $state(false);
  let pending = $state(false);

  const submit: SubmitFunction = () => {
    pending = true;
    return async ({ update }) => {
      await update();
      pending = false;
    };
  };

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

<svelte:head>
  <title>Sign in | Prosper Mint</title>
</svelte:head>

<div class="flex justify-center py-8 sm:py-20">
  <Card.Root class="w-full max-w-sm">
    <Card.Header class="justify-items-center text-center">
      <img src="/logo.png" alt="" class="mb-2 size-10" />
      <Card.Title>Sign in to Prosper Mint</Card.Title>
      <Card.Description>All your money, in one place.</Card.Description>
    </Card.Header>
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
            use:enhance={submit}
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
            <Button type="submit" class="w-full" disabled={pending}>
              {#if pending}
                <iconify-icon icon="lucide:loader-circle" class="animate-spin"
                ></iconify-icon>
              {/if}
              Send one-time code
            </Button>
          </form>
        {:else}
          <form
            class="flex flex-col gap-3"
            action="?/verifyOtp"
            method="post"
            use:enhance={submit}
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
              <Label for="login-code">6-digit code</Label>
              <InputOTP.Root
                inputId="login-code"
                name="code"
                maxlength={6}
                pattern={REGEXP_ONLY_DIGITS}
                required
              >
                {#snippet children({ cells })}
                  <InputOTP.Group class="w-full">
                    {#each cells as cell, i (i)}
                      <InputOTP.Slot {cell} class="flex-1" />
                    {/each}
                  </InputOTP.Group>
                {/snippet}
              </InputOTP.Root>
            </div>
            <Button type="submit" class="w-full" disabled={pending}>
              {#if pending}
                <iconify-icon icon="lucide:loader-circle" class="animate-spin"
                ></iconify-icon>
              {/if}
              Verify & sign in
            </Button>
            <Button
              type="button"
              variant="link"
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
