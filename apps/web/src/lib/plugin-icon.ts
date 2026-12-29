const LIMIT = 32768;
const ACCENT = /^#[0-9A-Fa-f]{6}$/;

/** Inline SVG that passes the contract's self-contained rules, or null. */
export function sanitizePluginSvg(svg: string | null | undefined): string | null {
  if (!svg) return null;
  const text = svg.trim();
  if (!text || text.length > LIMIT) return null;
  if (!/^<svg[\s>]/i.test(text)) return null;
  if (/<\s*script[\s>]/i.test(text) || /<\s*foreignObject[\s>]/i.test(text)) return null;
  if (/\son[a-z]+\s*=/i.test(text)) return null;
  if (/url\(\s*(?!#)/i.test(text)) return null;
  const hrefs = text.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi);
  for (const match of hrefs) {
    const target = match[1].trim();
    if (target && !target.startsWith("#")) return null;
  }
  return text;
}

export function sanitizePluginAccent(accent: string | null | undefined): string | null {
  if (!accent || !ACCENT.test(accent.trim())) return null;
  return accent.trim();
}

export function sanitizePluginPng(png: string | null | undefined): string | null {
  if (!png) return null;
  const text = png.trim();
  if (!text || text.length > LIMIT || !/^[A-Za-z0-9+/=\s]+$/.test(text)) return null;
  return text;
}
