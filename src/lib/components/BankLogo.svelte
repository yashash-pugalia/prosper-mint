<script lang="ts">
  import * as Avatar from "#lib/components/ui/avatar/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { getInstitution } from "#lib/institutions.ts";

  let {
    institution,
    sizeClass = "w-6 h-6",
  }: { institution: string; sizeClass?: string } = $props();

  const colors: Record<string, string> = {
    CASH: "bg-success text-background",
  };

  const upper = $derived((institution || "").toUpperCase().trim());
  const logoSrc = $derived(getInstitution(upper)?.logo);
  const initials = $derived(
    upper
      .replace(/\bBANK\b/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("") || "BK",
  );
</script>

<Avatar.Root class="{sizeClass} rounded after:rounded">
  {#if logoSrc}
    <Avatar.Image
      class="rounded object-contain"
      src={logoSrc}
      alt={institution}
    />
  {/if}
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        <Avatar.Fallback
          {...props}
          class="rounded text-[10px] font-bold tracking-tight {colors[upper] ??
            ''}"
        >
          {initials}
        </Avatar.Fallback>{/snippet}
    </Tooltip.Trigger><Tooltip.Content>{institution}</Tooltip.Content>
  </Tooltip.Root>
</Avatar.Root>
