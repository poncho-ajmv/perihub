<script lang="ts">
  // A mouse's drawing beside its settings. A keyboard has its own drawing above them (components/KeyboardDeck.svelte).
  import type { Snippet } from "svelte";
  import MouseDrawing from "./MouseDrawing.svelte";

  interface Props {
    mouse: boolean;
    /** The Logitech product id; the drawing is a plain mouse without one. */
    productId?: number | null;
    model?: string;
    children: Snippet;
  }

  let { mouse, productId = null, model, children }: Props = $props();
</script>

{#if mouse}
  <div class="device-stage">
    <div class="picture"><MouseDrawing productId={productId ?? 0} {model} /></div>
    <div class="controls">{@render children()}</div>
  </div>
{:else}
  {@render children()}
{/if}

<style>
  .device-stage { display: grid; grid-template-columns: clamp(170px, 26%, 300px) minmax(0, 1fr); gap: 32px; align-items: start; }
  .picture { position: sticky; top: 0; padding: 8px 0 24px; }
  .picture :global(svg) { width: 100%; height: auto; }
</style>
