import {
  STORYMAP_CONTENT_INSET_CSS,
  STORYMAP_COVER_CARD_MIN_HEIGHT_CSS,
  STORYMAP_COVER_CARD_PAD_Y_CSS,
  STORYMAP_COVER_MIN_HEIGHT_CSS,
  STORYMAP_COVER_TITLE_SIZE_CSS,
  STORYMAP_CREDITS_ENTRY_GAP_EM,
  STORYMAP_CREDITS_LINE_HEIGHT,
  STORYMAP_PAGE_MAX_CSS,
} from "@/lib/storymap-document";
import {
  STATIC_CURSOR_GRAB,
  STATIC_CURSOR_GRABBING,
} from "@/lib/static-site-export/map-cursors";
import { jsonForScriptTag } from "@/lib/static-site-export/scrub";
import { STORYMAP_STATIC_TYPE_SCALE } from "@/lib/static-site-export/storymap-chrome";
import { staticExportViewerJs } from "@/lib/static-site-export/viewer-js";

/**
 * Self-contained zip homepage. Layout lengths come from
 * `storymap-document` so Preview and the zip stay in lockstep.
 * Non-full-bleed rows cap at `STORYMAP_PAGE_MAX_CSS` (the editor stage)
 * with the same inner inset — not the old 960px column.
 * GitHub Pages / Cloudflare Pages serve this file as-is.
 */
export function staticExportIndexHtml(opts: {
  title: string;
  publication: unknown;
}): string {
  const payload = jsonForScriptTag(opts.publication);
  const js = staticExportViewerJs();
  const inset = STORYMAP_CONTENT_INSET_CSS;
  const pageMax = STORYMAP_PAGE_MAX_CSS;
  const coverMin = STORYMAP_COVER_MIN_HEIGHT_CSS;
  const coverCardMin = STORYMAP_COVER_CARD_MIN_HEIGHT_CSS;
  const coverCardPadY = STORYMAP_COVER_CARD_PAD_Y_CSS;
  const s = STORYMAP_STATIC_TYPE_SCALE;
  const bodyPt = `${Math.round(12 * s * 10) / 10}pt`;
  const headingPt = `${Math.round(15 * s * 10) / 10}pt`;
  const creditsPt = `${Math.round(10 * s * 10) / 10}pt`;
  const coverTitleSize = STORYMAP_COVER_TITLE_SIZE_CSS;
  const authorRem = `${Math.round(0.875 * s * 1000) / 1000}rem`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${escapeHtml(opts.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Montserrat:wght@500;600;700&display=swap" rel="stylesheet"/>
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.css"/>
  <style>
    :root {
      color-scheme: light;
      --font-inter: "Inter";
      --font-montserrat: "Montserrat";
      --sm-inset: ${inset};
      --sm-page-max: ${pageMax};
      --sm-cover-min: ${coverMin};
    }
    * { box-sizing: border-box; }
    html, body, #app { height: 100%; margin: 0; }
    body { overflow: hidden; background: #fff; color: #15202b; }
    /* Preview uses .no-scrollbar on the scrollport, not the browser chrome. */
    .viewport {
      height: 100%;
      overflow-x: hidden;
      overflow-y: auto;
      -ms-overflow-style: none;
      scrollbar-width: none;
      background: var(--sm-bg, #fff);
    }
    .viewport::-webkit-scrollbar { display: none; width: 0; height: 0; }

    .story {
      min-height: 100%;
      width: 100%;
      max-width: none;
      margin: 0;
      padding: 0;
      background: var(--sm-bg, #f3f5f7);
      color: var(--sm-ink, #15202b);
      font-family: var(--sm-body);
      font-size: var(--sm-body-size, ${bodyPt});
    }
    .story h1, .story h2 {
      font-family: var(--sm-display);
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .row { width: 100%; }
    .row.after-intro { margin-top: 1rem; }
    .row.inset {
      max-width: var(--sm-page-max, 1280px);
      width: 100%;
      margin-inline: auto;
      padding-inline: var(--sm-inset);
      box-sizing: border-box;
    }
    .row.full-bleed { width: 100%; max-width: none; }
    .row.stacked { display: flex; flex-direction: column; }
    .row.stacked > .cell { min-width: 0; flex: 1 1 auto; }
    @media (min-width: 768px) {
      .row.stacked { flex-direction: row; align-items: stretch; }
      .row.stacked > .cell { flex: var(--sm-col, 1) 1 0%; width: 0; }
    }

    .block { position: relative; }
    .block.pad { padding: 1.25rem 2rem 0.75rem; }
    .block.pad-stack { padding: 1rem 2rem 0.5rem; display: flex; flex-direction: column; height: 100%; }
    @media (min-width: 768px) {
      .row.stacked > .cell:first-child .pad-stack { padding-left: 2rem; padding-right: 0.5rem; }
      .row.stacked > .cell:last-child .pad-stack { padding-right: 2rem; padding-left: 0.5rem; }
      .row.stacked > .cell:not(:first-child):not(:last-child) .pad-stack {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
    }
    .block h2 {
      margin: 0 0 0.5rem;
      font-size: var(--sm-heading-size, ${headingPt});
      line-height: 1.25;
    }
    .block h2:last-child { margin-bottom: 0; }
    .block .body {
      font-size: var(--sm-body-size, ${bodyPt});
      line-height: 1.625;
    }
    .block .body > .p {
      margin: 0 0 0.55em;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .block .body > .p:last-child { margin-bottom: 0; }
    .block .body > .p.h {
      margin: 0.85em 0 0.28em;
      font-weight: 600;
      line-height: 1.25;
    }
    .block .body > .p.h:first-child { margin-top: 0; }
    .block .body > .p.sh {
      margin: 0.7em 0 0.22em;
      font-weight: 600;
      line-height: 1.3;
    }
    .block .body > .p.sh:first-child { margin-top: 0; }
    .block .body > .p.li {
      margin-bottom: 0.45em;
      margin-left: 0.85em;
      padding-left: 1.35em;
      text-indent: -1.35em;
    }
    .block .body > .p.li + .p:not(.li) { margin-top: 0.85em; }
    .block .cap {
      font-size: ${Math.round(12 * s)}px;
      color: var(--sm-muted);
      margin-top: 0.5rem;
    }
    .block .cap a.cite-mark { margin-left: 0.15em; }
    .csv-chip {
      display: inline;
      vertical-align: baseline;
      margin: 0 0.12em;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: none;
      color: inherit;
      font-weight: 600;
      font-size: inherit;
      line-height: inherit;
      text-decoration: none !important;
      white-space: nowrap;
      cursor: pointer;
    }
    .csv-chip::before {
      content: "";
      display: inline-block;
      width: 1.05em;
      height: 1.05em;
      margin-right: 0.35em;
      vertical-align: -0.18em;
      background-color: currentColor;
      -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z'/%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M14 3v5h5'/%3E%3Ctext x='12' y='17.2' text-anchor='middle' font-size='6' font-weight='700' font-family='Arial,sans-serif' fill='black' stroke='none'%3ECSV%3C/text%3E%3C/svg%3E") center / contain no-repeat;
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z'/%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M14 3v5h5'/%3E%3Ctext x='12' y='17.2' text-anchor='middle' font-size='6' font-weight='700' font-family='Arial,sans-serif' fill='black' stroke='none'%3ECSV%3C/text%3E%3C/svg%3E") center / contain no-repeat;
    }
    .csv-chip svg { display: none; }
    .block .p.li .csv-chip { text-indent: 0; }
    .block img.media {
      width: 100%;
      height: auto;
      display: block;
      object-fit: contain;
      background: transparent;
      border: 1px solid rgba(228, 228, 231, 0.8);
      border-radius: 2px;
      cursor: zoom-in;
    }
    .block .media-crop {
      position: relative;
      width: 100%;
      overflow: hidden;
      background: #e4e4e7;
      border: 1px solid rgba(228, 228, 231, 0.8);
      border-radius: 2px;
      cursor: zoom-in;
    }
    .sm-lightbox {
      position: fixed;
      inset: 0;
      z-index: 80;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      cursor: zoom-out;
    }
    .sm-lightbox[hidden] { display: none; }
    .sm-lightbox-blur {
      position: absolute;
      inset: 0;
      background: rgba(24, 24, 27, 0.45);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .sm-lightbox-stage {
      position: relative;
      z-index: 1;
      max-width: 96vw;
      max-height: 92vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sm-lightbox-stage > img {
      max-width: 96vw;
      max-height: 92vh;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    .sm-lightbox-crop {
      position: relative;
      overflow: hidden;
      max-width: 96vw;
      max-height: 92vh;
    }
    .sm-lightbox-crop img {
      position: absolute;
      max-width: none;
      display: block;
    }
    .block .media-crop img {
      position: absolute;
      max-width: none;
      display: block;
    }
    .block video.media {
      width: 100%;
      height: auto;
      display: block;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      background: #e4e4e7;
      border: 1px solid rgba(228, 228, 231, 0.8);
      border-radius: 2px;
    }
    .block.media-center { justify-content: center; min-height: 0; }
    .sm-map, .full-map { width: 100%; height: 420px; }
    .map-shell { position: relative; width: 100%; height: 420px; overflow: hidden; border: 1px solid rgba(228, 228, 231, 0.8); border-radius: 2px; }
    .map-shell .sm-map, .map-shell .full-map { width: 100%; height: 100%; }
    .map-shell.map-frame, .row.stacked .map-shell { height: auto; aspect-ratio: 16 / 9; }
    .block.pad-full { padding: 1.25rem 0 0.75rem; }
    .block.pad-full h2, .block.pad-full .cap { padding-left: 2rem; padding-right: 2rem; }
    .map-page { display: flex; flex-direction: column; height: 100vh; height: 100dvh; font-family: Inter, system-ui, sans-serif; }
    .map-page .map-shell { flex: 1; min-height: 0; height: auto; border: 0; border-radius: 0; }
    /* The key may use the full map height, less its own button and the edges. */
    .map-page .map-shell { container-type: size; }
    .map-page .map-legend-panel { max-height: 60vh; max-height: calc(100cqh - 52px); }
    .cover .map-shell.cover-bg { position: absolute; inset: 0; height: auto; }
    .map-inspect {
      position: absolute;
      top: 10px;
      right: 50px;
      z-index: 6;
      width: min(280px, calc(100% - 60px));
      max-height: min(340px, calc(100% - 56px));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid #e4e4e7;
      border-radius: 6px;
      background: rgba(255,255,255,0.95);
      box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
      font-family: Inter, system-ui, sans-serif;
    }
    .map-inspect[hidden] { display: none; }
    .map-inspect-head {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 8px 8px 8px 12px;
      border-bottom: 1px solid #f4f4f5;
      flex-shrink: 0;
    }
    .map-inspect-head-text { min-width: 0; flex: 1; }
    .map-inspect-title {
      margin: 0;
      font-size: 13px;
      font-weight: 600;
      color: #27272a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-inspect-layer {
      margin: 2px 0 0;
      font-size: 11px;
      color: #71717a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-inspect-close {
      border: 0;
      background: transparent;
      color: #a1a1aa;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 2px 4px;
      border-radius: 4px;
    }
    .map-inspect-close:hover { background: #f4f4f5; color: #3f3f46; }
    .map-inspect-body {
      flex: 1;
      overflow-y: auto;
      min-height: 0;
      padding: 8px 12px;
      scrollbar-width: thin;
      scrollbar-color: #d4d4d8 transparent;
    }
    .map-inspect-row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 20px;
      margin: 0 0 3px;
      font-size: 12px;
      line-height: 1.35;
    }
    .map-inspect-row.is-multi {
      align-items: flex-start;
    }
    .map-inspect-row:last-child { margin-bottom: 0; }
    .map-inspect-k {
      flex: 0 0 42%;
      color: #71717a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-inspect-v {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      color: #18181b;
      font-weight: 500;
    }
    .map-inspect-row:not(.is-multi) .map-inspect-line {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-inspect-v-text { color: #18181b; }
    .map-inspect-line { min-width: 0; word-break: break-word; }
    .map-inspect-link {
      color: #2563eb;
      text-decoration: underline;
      word-break: break-all;
    }
    .map-inspect-copy {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      margin-top: 2px;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: #a1a1aa;
      cursor: pointer;
    }
    .map-inspect-copy:hover { background: #f4f4f5; color: #3f3f46; }
    .map-inspect-bar-row { display: flex; align-items: center; gap: 6px; min-height: 20px; margin: 0 0 3px; font-size: 12px; }
    .map-inspect-bar { position: relative; flex: 1; height: 6px; border-radius: 99px; background: #f4f4f5; overflow: hidden; }
    .map-inspect-bar-fill { position: absolute; top: 0; bottom: 0; background: #0f766e; border-radius: 99px; }
    .map-inspect-bar-n { flex: 0 0 auto; color: #3f3f46; font-variant-numeric: tabular-nums; }
    .map-inspect-text { margin: 0 0 6px; font-size: 11px; line-height: 1.35; color: #3f3f46; white-space: pre-wrap; }
    .map-inspect-list { margin: 0 0 6px; padding-left: 14px; font-size: 12px; color: #3f3f46; }
    .map-credit {
      position: absolute;
      left: 8px;
      bottom: 8px;
      z-index: 20;
      display: flex;
      align-items: flex-end;
      gap: 6px;
      pointer-events: none;
    }
    .map-credit-btn {
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid rgba(228, 228, 231, 0.9);
      border-radius: 8px;
      background: #fff;
      color: #52525b;
      box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
      cursor: pointer;
    }
    .map-credit.open .map-credit-btn,
    .map-credit-btn:hover { background: #f4f4f5; color: #18181b; }
    .map-credit-text {
      pointer-events: none;
      max-width: 0;
      opacity: 0;
      overflow: hidden;
      white-space: nowrap;
      margin: 0;
      padding: 4px 8px;
      font-size: 9px;
      letter-spacing: 0.02em;
      color: #71717a;
      background: rgba(255,255,255,0.95);
      border: 1px solid #e4e4e7;
      border-radius: 6px;
      box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
      transition: max-width 0.3s ease, opacity 0.3s ease;
    }
    .map-credit.open .map-credit-text { max-width: 220px; opacity: 1; }
    .map-legend-wrap {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      pointer-events: none;
    }
    .map-legend-btn {
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid rgba(228, 228, 231, 0.9);
      border-radius: 8px;
      background: #fff;
      color: #52525b;
      box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
      cursor: pointer;
    }
    .map-legend-btn:hover, .map-legend-wrap.open .map-legend-btn {
      background: #f4f4f5;
      color: #18181b;
    }
    .map-legend-panel {
      display: none;
      pointer-events: auto;
      max-width: 220px;
      max-height: 240px;
      overflow: auto;
      scrollbar-width: thin;
      scrollbar-color: #d4d4d8 transparent;
      margin: 0 0 4px;
      padding: 8px 10px;
      font-size: 10px;
      color: #27272a;
      background: rgba(255,255,255,0.96);
      border: 1px solid #e4e4e7;
      border-radius: 8px;
      box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
    }
    .map-legend-wrap.open .map-legend-panel { display: block; }
    .map-legend-row { display: flex; align-items: center; gap: 6px; margin: 3px 0; font-size: 11px; line-height: 1.3; color: #18181b; }
    .map-legend-label { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .map-legend-item { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #3f3f46; font-weight: 400; }
    .map-legend-group { margin: 6px 0; }
    .map-legend-bi { display: grid; gap: 1px; margin-top: 4px; }
    .map-legend-cell { width: 14px; height: 14px; }
    .map-legend-axis { margin-top: 4px; font-size: 10px; color: #52525b; }
    .map-legend-size { display: flex; justify-content: center; flex-shrink: 0; }
    .map-legend-size i { border-radius: 999px; background: #a1a1aa; }
    .map-legend-swatch {
      width: 10px; height: 10px; border-radius: 999px; border: 1px solid rgb(0 0 0 / 0.12); flex-shrink: 0;
    }
    .maplibregl-ctrl-attrib { display: none !important; }
    /* Same grab hands as /cursors: 1px edge, finger lines kept. Windows system grab vanishes on light tiles. */
    .maplibregl-canvas,
    .maplibregl-canvas-container,
    .maplibregl-canvas-container.maplibregl-interactive {
      cursor: ${STATIC_CURSOR_GRAB};
    }
    .maplibregl-canvas:active,
    .maplibregl-canvas-container:active,
    .maplibregl-canvas[style*="grabbing"],
    .maplibregl-canvas-container[style*="grabbing"] {
      cursor: ${STATIC_CURSOR_GRABBING};
    }
    .maplibregl-canvas[style*="cursor: grab"]:not([style*="grabbing"]),
    .maplibregl-canvas[style*="cursor:grab"]:not([style*="grabbing"]) {
      cursor: ${STATIC_CURSOR_GRAB} !important;
    }

    /* Cover — same rules as IntroductionBlock (full-bleed / overlay / transparent). */
    .cover {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: center;
      overflow: hidden;
      width: 100%;
      min-height: var(--sm-cover-min);
      color: var(--sm-cover-text, #fff);
    }
    .cover.split { min-height: max(620px, 88svh); display: grid; grid-template-columns: 1fr; }
    @media (min-width: 768px) {
      .cover.split { grid-template-columns: 1fr 1fr; }
    }
    .cover-bg {
      position: absolute;
      inset: 0;
      background-size: cover;
      background-position: center;
    }
    .cover-scrim { position: absolute; inset: 0; }
    .cover-stack {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-height: inherit;
      width: 100%;
      padding: 8rem 2rem;
    }
    @media (min-width: 768px) {
      .cover-stack { padding: 10rem 3.5rem; }
    }
    .cover-stack.align-left { align-items: flex-start; text-align: left; }
    .cover-stack.align-right { align-items: flex-end; text-align: right; }
    .cover-stack.align-center { align-items: center; text-align: center; }
    .cover-card {
      display: flex;
      flex-direction: column;
      justify-content: center;
      width: 100%;
      max-width: 48rem;
      min-width: min(100%, 256px);
      min-height: ${coverCardMin};
      border-radius: 0.75rem;
      padding: ${coverCardPadY} 1.5rem;
    }
    .cover-stack.align-left .cover-card { margin-right: auto; }
    .cover-stack.align-right .cover-card { margin-left: auto; }
    .cover-stack.align-center .cover-card { margin-inline: auto; }
    .cover-card.panel {
      background: var(--sm-panel-fill);
      box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.18);
      backdrop-filter: blur(12px);
    }
    .cover-card h1 {
      margin: 0;
      font-size: ${coverTitleSize};
      font-weight: 600;
      letter-spacing: -0.025em;
      line-height: 1.12;
      white-space: pre-wrap;
      overflow-wrap: break-word;
      word-break: break-word;
      color: var(--sm-cover-text, #fff);
    }
    .cover-card .cover-sub {
      margin: 1rem auto 0;
      max-width: 36rem;
      font-family: var(--sm-body);
      font-size: var(--sm-body-size, ${bodyPt});
      color: var(--sm-cover-muted, rgba(255,255,255,0.9));
      white-space: pre-wrap;
      overflow-wrap: break-word;
    }
    .cover-stack.align-left .cover-sub { margin-left: 0; margin-right: auto; max-width: 42rem; }
    .cover-stack.align-right .cover-sub { margin-right: 0; margin-left: auto; max-width: 42rem; }
    .cover-card .cover-author {
      margin: 1.5rem 0 0;
      font-size: ${authorRem};
      font-weight: 500;
      color: var(--sm-cover-muted, rgba(255,255,255,0.9));
    }
    .cover-card .cover-date {
      margin: 1.5rem 0 0;
      font-size: ${authorRem};
      font-weight: 500;
      color: var(--sm-cover-muted, rgba(255,255,255,0.9));
    }
    .cover-card .cover-author + .cover-date { margin-top: 0.35rem; }
    .cover-split-media { position: relative; min-height: 240px; background: #f4f4f5; }
    .cover-split-media .cover-bg { position: absolute; }

    /* Citations: Preview paints quote/paraphrase as roman inherit; only marks + real links underline. */
    a { color: inherit; }
    a.link { color: #1a73e8; text-decoration: underline; }
    a.cite-mark { color: inherit; text-decoration: underline; }
    a.cite-quote, a.cite-paraphrase, span.cite-quote, span.cite-paraphrase {
      color: inherit;
      text-decoration: none;
      font-style: normal;
      cursor: inherit;
    }
    a.cite-mark.fn, span.cite-mark.fn {
      color: inherit;
      text-decoration: none;
      vertical-align: super;
      font-size: 0.75em;
      line-height: 1;
    }
    .credits {
      border-top: 1px solid #e4e4e7;
      padding: 3rem 1.5rem;
    }
    .credits .body {
      color: var(--sm-ink, #15202b);
      font-size: var(--sm-credits-size, ${creditsPt});
      line-height: ${STORYMAP_CREDITS_LINE_HEIGHT};
      text-align: left;
    }
    .credits.cols-2 .body { column-count: 2; column-gap: 1.75rem; }
    .credits.cols-3 .body { column-count: 3; column-gap: 1.75rem; }
    .credits.cols-2 h2, .credits.cols-3 h2 { text-align: center; }
    .credits .body > .p,
    .credits .body > .p.li {
      margin: 0 0 ${STORYMAP_CREDITS_ENTRY_GAP_EM}em;
      break-inside: avoid;
    }
    .credits .body > .p:last-child { margin-bottom: 0; }
    .credits a.link { color: #1a73e8; }
    .sm-viz {
      border: 1px solid #e4e4e7;
      background: #fff;
      overflow: hidden;
    }
    .sm-viz-title {
      border-bottom: 1px solid #f4f4f5;
      padding: 6px 12px;
      font-size: 11px;
      font-weight: 500;
      color: #71717a;
    }
    .sm-viz-body { padding: 8px; display: flex; justify-content: center; overflow: auto; }
    .sm-viz-body svg { max-width: 100%; height: auto; display: block; }
    .sm-table {
      display: grid;
      gap: 1px;
      width: 100%;
      overflow: auto;
    }
    .sm-table-h, .sm-table-c {
      padding: 2px 4px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sm-table-empty { font-size: 12px; color: #a1a1aa; padding: 16px; text-align: center; }
    hr.div { border: 0; border-top: 1px solid #d4d4d8; margin: 1.5rem auto; width: 100%; }
    .map-page header { padding: 0.75rem 1rem; background: #fff; border-bottom: 1px solid #e4e4e7; }
    .map-page h1 { margin: 0; font-size: 1.05rem; }
    .map-page header p { margin: 0.25rem 0 0; font-size: 0.8rem; color: #64748b; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script type="application/json" id="publication">${payload}</script>
  <script src="https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.js"></script>
  <script>${js}</script>
</body>
</html>
`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
