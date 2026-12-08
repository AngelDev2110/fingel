<script lang="ts">
  let {
    size = 16,
    thickness = 2,
    label = 'Cargando',
    tone = 'inherit',
  }: {
    size?: number;
    thickness?: number;
    label?: string;
    tone?: 'inherit' | 'accent' | 'muted';
  } = $props();

  const colorStyle = $derived(
    tone === 'accent' ? 'var(--accent)' : tone === 'muted' ? 'var(--muted)' : 'currentColor',
  );
</script>

<progress
  class="fg-spinner"
  aria-label={label}
  style={`--fg-spinner-size:${size}px;--fg-spinner-thickness:${thickness}px;--fg-spinner-color:${colorStyle};`}
></progress>
