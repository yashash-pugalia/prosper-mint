<script lang="ts">
  import * as Avatar from "#lib/components/ui/avatar/index.js";
  import { getInstitution } from "#lib/institutions.ts";

  let {
    institution,
    sizeClass = "w-6 h-6",
  }: { institution: string; sizeClass?: string } = $props();

  const colors: Record<string, string> = {
    CASH: "bg-emerald-700 text-white",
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
      class="rounded bg-white object-contain"
      src={logoSrc}
      alt={institution}
    />
  {/if}
  <Avatar.Fallback
    class="rounded text-[10px] font-bold tracking-tight {colors[upper] ?? ''}"
    title={institution}
  >
    {initials}
  </Avatar.Fallback>
</Avatar.Root>
