"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, Copy, Link2, X } from "lucide-react";

type Props = {
  open: boolean;
  onClose: () => void;
  title?: string;
  path: string;
  kindLabel?: string;
  /** Published maps: copy link only, no social tiles. */
  copyOnly?: boolean;
};

/** Geometric share sheet — copy link + social intent URLs (no OAuth). */
export function SharePublicationDialog({
  open,
  onClose,
  title = "Share this item",
  path,
  kindLabel = "item",
  copyOnly = false,
}: Props) {
  const [copied, setCopied] = useState(false);
  const absoluteUrl = useMemo(() => {
    if (typeof window === "undefined") return path;
    try {
      return new URL(path, window.location.origin).toString();
    } catch {
      return path;
    }
  }, [path]);

  if (!open) return null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  }

  const enc = encodeURIComponent(absoluteUrl);
  const text = encodeURIComponent(`Check out this ${kindLabel}`);

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
          <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
          <button
            type="button"
            className="p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {copyOnly ? null : (
        <div className="px-4 pt-4 pb-2">
          <p className="mb-3 text-[11px] font-medium tracking-wide text-zinc-500 uppercase">
            Share
          </p>
          <div className="flex flex-wrap gap-4">
            <ShareTile
              label={copied ? "Copied" : "Copy link"}
              onClick={() => void copyLink()}
              bg="#e8f4fb"
            >
              {copied ? (
                <Check className="size-5 text-teal-700" strokeWidth={2} />
              ) : (
                <Link2 className="size-5 text-zinc-800" strokeWidth={1.75} />
              )}
            </ShareTile>
            <ShareTile
              label="Facebook"
              href={`https://www.facebook.com/sharer/sharer.php?u=${enc}`}
              bg="#1877f2"
              light
            >
              <span className="text-lg font-bold text-white">f</span>
            </ShareTile>
            <ShareTile
              label="X"
              href={`https://twitter.com/intent/tweet?url=${enc}&text=${text}`}
              bg="#0f0f0f"
              light
            >
              <span className="text-sm font-bold text-white">𝕏</span>
            </ShareTile>
            <ShareTile
              label="LinkedIn"
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${enc}`}
              bg="#0a66c2"
              light
            >
              <span className="text-[11px] font-bold tracking-tight text-white">
                in
              </span>
            </ShareTile>
          </div>
        </div>
        )}

        <div className="px-4 pt-2 pb-4">
          <p className="mb-2 text-[11px] text-zinc-500">Link</p>
          <div className="flex items-stretch gap-1 border border-zinc-200 bg-zinc-50">
            <input
              readOnly
              value={absoluteUrl}
              className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[11px] text-zinc-700 outline-none"
            />
            <button
              type="button"
              onClick={() => void copyLink()}
              className="flex items-center gap-1 border-l border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-white"
            >
              <Copy className="size-3.5" />
              Copy
            </button>
          </div>
          <p className="mt-3 text-[10px] text-zinc-400">
            Scan or open the link on a mobile device. Visibility follows the
            publish settings (private / unlisted / public).
          </p>
        </div>
      </div>
    </div>
  );
}

function ShareTile({
  label,
  children,
  onClick,
  href,
  bg,
  light,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  bg: string;
  light?: boolean;
}) {
  const inner = (
    <>
      <span
        className={`flex size-12 items-center justify-center ${light ? "" : "border border-zinc-200/80"}`}
        style={{ background: bg }}
      >
        {children}
      </span>
      <span className="text-[10px] font-medium text-zinc-600">{label}</span>
    </>
  );
  const cls =
    "flex w-[4.5rem] flex-col items-center gap-1.5 text-center hover:opacity-90";
  if (href) {
    return (
      <a
        className={cls}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {inner}
      </a>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick}>
      {inner}
    </button>
  );
}
