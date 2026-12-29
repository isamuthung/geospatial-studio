/** Wait until all Design map previews report MapLibre idle (export-safe). */

export const DESIGN_MAP_IDLE_ATTR = "data-map-idle";

export function markDesignMapBusy(el: HTMLElement) {
  el.setAttribute(DESIGN_MAP_IDLE_ATTR, "0");
}

export function markDesignMapIdle(el: HTMLElement) {
  el.setAttribute(DESIGN_MAP_IDLE_ATTR, "1");
}

export async function waitForDesignMapsIdle(
  root: ParentNode = document,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>("[data-design-map-preview]"),
    );
    if (nodes.length === 0) {
      await nextFrame();
      continue;
    }
    const ready = nodes.every(
      (n) => n.getAttribute(DESIGN_MAP_IDLE_ATTR) === "1",
    );
    if (ready) return;
    await sleep(40);
  }
}

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function nextFrame() {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}
