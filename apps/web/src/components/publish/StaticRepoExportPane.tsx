"use client";

import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  CARTO_BASEMAP_DASHBOARD_URL,
  CARTO_BASEMAP_KEY_URL,
  CARTO_BASEMAP_TERMS_URL,
  normalizeExportCartoKey,
} from "@/lib/static-site-export/export-carto-key";

export type StaticRepoExportOpts = {
  cartoApiKey?: string;
};

type Props = {
  kind: "storymap" | "map";
  busy?: boolean;
  onToast?: (msg: string) => void;
  onDownload: (opts?: StaticRepoExportOpts) => void | Promise<void>;
};

function HelpRow({
  id,
  label,
  open,
  onToggle,
  children,
}: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className="px-2.5 py-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`export-help-${id}`}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
      >
        <span className="text-[10.5px] font-medium text-zinc-800">{label}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-zinc-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
          strokeWidth={2}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          id={`export-help-${id}`}
          className="mt-1.5 space-y-1.5 text-[10px] leading-relaxed text-zinc-600"
        >
          {children}
        </div>
      ) : null}
    </li>
  );
}

export function StaticRepoExportPane({
  kind,
  busy,
  onToast,
  onDownload,
}: Props) {
  const [openId, setOpenId] = useState<string | null>("host");
  const [cartoKey, setCartoKey] = useState("");
  const story = kind === "storymap";

  function toggle(id: string) {
    setOpenId((cur) => (cur === id ? null : id));
  }

  function download() {
    const parsed = normalizeExportCartoKey(cartoKey);
    if (!parsed.ok) {
      onToast?.(
        parsed.reason === "platform"
          ? "Use your own CARTO basemap key. The Geospatial Intelligence key cannot go in a zip."
          : "That CARTO key looks too short. Paste a full basemap API key, or leave it blank for OpenFreeMap.",
      );
      return;
    }
    void onDownload(
      parsed.key ? { cartoApiKey: parsed.key } : undefined,
    );
  }

  return (
    <div className="space-y-2.5">
      <ul className="divide-y divide-zinc-100 rounded-md border border-zinc-200 bg-white">
        <HelpRow
          id="what"
          label="What You Get"
          open={openId === "what"}
          onToggle={() => toggle("what")}
        >
          {story ? (
            <p>
              The zip is a frozen copy of Preview — the story, maps, charts,
              tables, and sources as they look right now. Clicking a map feature
              still shows its attributes. If you edit the Storymap later,
              download again. This copy does not stay linked to the live
              project.
            </p>
          ) : (
            <p>
              The zip is a frozen copy of this map — layers and the view as they
              look right now. If the workspace or catalog changes, download
              again. This copy does not stay linked to the live project.
            </p>
          )}
        </HelpRow>
        <HelpRow
          id="basemap"
          label="Basemaps"
          open={openId === "basemap"}
          onToggle={() => toggle("basemap")}
        >
          <p>
            Default is free OpenFreeMap (Light Grey / Dark Grey). Terrain and
            Satellite use Esri. The zip never includes Geospatial Intelligence’s
            CARTO key. If you want CARTO tiles on GitHub Pages or a local
            folder, request your own free basemap key and paste it below.
          </p>
          <ol className="list-decimal space-y-0.5 pl-3.5">
            <li>
              Request a key at{" "}
              <a
                href={CARTO_BASEMAP_KEY_URL}
                target="_blank"
                rel="noreferrer"
                className="text-teal-800 underline"
              >
                carto.com/basemaps/apikey
              </a>
              . No CARTO workspace account is required; the key is emailed
              immediately.
            </li>
            <li>
              Optionally restrict it to your site on the{" "}
              <a
                href={CARTO_BASEMAP_DASHBOARD_URL}
                target="_blank"
                rel="noreferrer"
                className="text-teal-800 underline"
              >
                basemaps dashboard
              </a>{" "}
              (your GitHub Pages or Cloudflare URL).
            </li>
            <li>
              Paste the key below before Download Zip. The key is written into
              the zip — anyone with the files can see it, so restrict the
              domain.{" "}
              <a
                href={CARTO_BASEMAP_TERMS_URL}
                target="_blank"
                rel="noreferrer"
                className="text-teal-800 underline"
              >
                CARTO basemap terms
              </a>
              .
            </li>
          </ol>
        </HelpRow>
        <HelpRow
          id="host"
          label="Host It Yourself"
          open={openId === "host"}
          onToggle={() => toggle("host")}
        >
          <p>
            Download the zip, unzip it, then pick one path. The site is just
            files — no login and no server of ours.
          </p>
          <p className="font-medium text-zinc-700">On your computer</p>
          <ol className="list-decimal space-y-0.5 pl-3.5">
            <li>Unzip the folder.</li>
            <li>
              In that folder, run <code className="text-[9.5px]">npx serve</code>{" "}
              (or any static file server).
            </li>
            <li>Open the URL it prints. Double-clicking index.html often breaks maps.</li>
          </ol>
          <p className="font-medium text-zinc-700">GitHub Pages</p>
          <ol className="list-decimal space-y-0.5 pl-3.5">
            <li>Create a GitHub repository and upload the unzipped files (or push them).</li>
            <li>
              Repo Settings → Pages → Build and deployment → Deploy from a
              branch.
            </li>
            <li>
              Branch <code className="text-[9.5px]">main</code>, folder{" "}
              <code className="text-[9.5px]">/ (root)</code> — or put the files
              in <code className="text-[9.5px]">/docs</code> and choose that.
            </li>
            <li>Save, wait a minute, then open the Pages URL GitHub shows.</li>
          </ol>
          <p className="font-medium text-zinc-700">Cloudflare Pages</p>
          <ol className="list-decimal space-y-0.5 pl-3.5">
            <li>In Cloudflare, go to Workers &amp; Pages → Create → Pages.</li>
            <li>Choose Upload assets and upload the unzipped folder.</li>
            <li>Deploy, then use the URL Cloudflare gives you.</li>
          </ol>
        </HelpRow>
      </ul>
      <label className="block space-y-1">
        <span className="text-[10px] font-medium text-zinc-500">
          Optional CARTO key
        </span>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={cartoKey}
          onChange={(e) => setCartoKey(e.target.value)}
          placeholder="Leave blank for free OpenFreeMap"
          className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-800 outline-none focus:border-teal-600"
        />
        <p className="text-[9.5px] leading-snug text-zinc-400">
          Default is OpenFreeMap. A pasted key is yours, not ours, and is stored
          in the zip.
        </p>
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={download}
        className="w-full cursor-pointer rounded-md bg-teal-700 py-2 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
      >
        {busy ? "Preparing Zip…" : "Download Zip"}
      </button>
    </div>
  );
}
