<script lang="ts">
  let {
    value,
    max = 100,
    label,
    slim = false,
  }: {
    value?: number;
    max?: number;
    label: string;
    slim?: boolean;
  } = $props();

  const clampedValue = $derived(
    value === undefined ? undefined : Math.max(0, Math.min(max, Math.round(value))),
  );
</script>

<progress
  class="fg-progress"
  class:slim
  aria-label={label}
  value={clampedValue}
  max={clampedValue !== undefined ? max : undefined}
></progress>
