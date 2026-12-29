import { ExternalLink, Globe, Lock, Users } from "lucide-react";

import {
  StaticRepoExportPane,
  type StaticRepoExportOpts,
} from "@/components/publish/StaticRepoExportPane";
import {
  type StorymapDocument,
  type StorymapShareVisibility,
} from "@/lib/storymap-document";

type ShipSubpane = "publish" | "repo";

type Props = {
  storymap: StorymapDocument;
  patch: (p: Partial<StorymapDocument>) => void;
  onPublish: () => void | Promise<void>;
  publishing: boolean;
  saveReady: boolean;
  onFlushSave?: () => Promise<boolean>;
  onToast: (msg: string) => void;
  exporting?: boolean;
  onExportZip: (opts?: StaticRepoExportOpts) => void | Promise<void>;
  subpane: ShipSubpane;
  onSubpaneChange: (pane: ShipSubpane) => void;
};

export function StorymapShipPanel({
  storymap,
  patch,
  onPublish,
  publishing,
  saveReady,
  onFlushSave,
  onToast,
  exporting,
  onExportZip,
  subpane,
  onSubpaneChange,
}: Props) {
  async function publishSavedStorymap() {
    if (!saveReady) return;
    const ok = onFlushSave ? await onFlushSave() : true;
    if (!ok) onToast("Save Failed — Try Again Before Publishing");
    if (!ok) return;
    await onPublish();
  }

  const shareOptions: {
    id: StorymapShareVisibility;
    label: string;
    blurb: string;
    icon: typeof Globe;
  }[] = [
    {
      id: "private",
      label: "Private",
      blurb: "Only you can open the published link.",
      icon: Lock,
    },
    {
      id: "unlisted",
      label: "Unlisted",
      blurb: "Anyone with the link can open it.",
      icon: Users,
    },
    {
      id: "public",
      label: "Public",
      blurb: "Open on the web; you can list it in Search.",
      icon: Globe,
    },
  ];

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-1 rounded-md border border-teal-100 bg-teal-50/40 p-0.5">
        {(
          [
            ["publish", "Publish"],
            ["repo", "Export as Website"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onSubpaneChange(id)}
            className={`rounded px-1.5 py-1.5 text-[10px] font-semibold ${
              subpane === id
                ? "bg-white text-teal-900 shadow-sm"
                : "text-teal-800/70 hover:text-teal-950"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subpane === "publish" ? (
        <div className="space-y-2">
          <p className="text-[10px] leading-snug text-zinc-500">
            Host this Storymap on Geospatial Intelligence at /s/{storymap.slug}.
          </p>
          <div className="grid grid-cols-3 gap-1">
            {shareOptions.map(({ id, label, blurb, icon: Icon }) => (
              <button
                key={id}
                type="button"
                title={blurb}
                onClick={() =>
                  patch({ share: { ...storymap.share, visibility: id } })
                }
                className={`flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md border px-1 py-2 text-center ${
                  storymap.share.visibility === id
                    ? "border-teal-600 bg-teal-50 text-teal-900"
                    : "border-zinc-200 bg-white text-zinc-500 hover:bg-teal-50/50"
                }`}
              >
                <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate text-[9.5px] font-medium">
                  {label}
                </span>
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            {storymap.share.visibility === "unlisted" ? (
              <label className="flex cursor-pointer items-center justify-between rounded-md border border-teal-100 bg-white px-2 py-1.5 text-[10px]">
                Require SI Sign-In
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={storymap.share.requireSiSignIn}
                  onChange={(e) =>
                    patch({
                      share: {
                        ...storymap.share,
                        requireSiSignIn: e.target.checked,
                      },
                    })
                  }
                />
              </label>
            ) : null}
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-teal-100 bg-white px-2 py-1.5 text-[10px]">
              Show In Search
              <input
                type="checkbox"
                className="accent-check"
                checked={storymap.share.showInSearch}
                disabled={storymap.share.visibility !== "public"}
                onChange={(e) =>
                  patch({
                    share: {
                      ...storymap.share,
                      showInSearch: e.target.checked,
                    },
                  })
                }
              />
            </label>
          </div>

          {storymap.published ? (
            <a
              href={`/s/${storymap.slug}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1 text-[10px] text-teal-800 hover:underline"
            >
              Open /s/{storymap.slug}
              <ExternalLink className="size-3" />
            </a>
          ) : null}

          <button
            type="button"
            disabled={publishing || !saveReady}
            onClick={() => void publishSavedStorymap()}
            className="w-full cursor-pointer rounded-md bg-teal-700 py-2 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {!saveReady
              ? "Waiting For Autosave…"
              : publishing
                ? "Publishing…"
                : storymap.published
                  ? "Update Publication"
                  : "Publish Storymap"}
          </button>
        </div>
      ) : (
        <StaticRepoExportPane
          kind="storymap"
          busy={exporting || !saveReady}
          onToast={onToast}
          onDownload={onExportZip}
        />
      )}
    </div>
  );
}
