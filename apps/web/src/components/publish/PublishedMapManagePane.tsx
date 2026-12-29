"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Save } from "lucide-react";

import { FixedCenterPane } from "@/components/ui/FixedCenterPane";
import {
  DEFAULT_PUBLISHED_VIEWER,
  collectOverlayFields,
  overlayDisplayTitle,
  resolvePublishedViewer,
  type PublishedLegendPlacement,
  type PublishedMapDocument,
  type PublishedMetadataVisibility,
  type PublishedOverlayInspect,
  type PublishedViewerSettings,
} from "@/lib/published-map";
import type { MapBlock } from "@/lib/workspace-board";
import { fieldLabel } from "@/lib/field-labels";

type LayerEdit = {
  title: string;
  description: string;
  inspectEnabled: boolean;
  displayField: string;
  visibleFields: string[];
  allFields: string[];
  fieldAliases: Record<string, string>;
};

type Props = {
  open: boolean;
  publicationId: string;
  slug: string;
  title: string;
  description?: string | null;
  document: PublishedMapDocument | Record<string, unknown> | null;
  onClose: () => void;
  onSaved?: () => void;
};

export function PublishedMapManagePane({
  open,
  publicationId,
  slug,
  title: initialTitle,
  description: initialDescription,
  document: rawDocument,
  onClose,
  onSaved,
}: Props) {
  const document = (rawDocument || {}) as PublishedMapDocument;
  const mapBlock = (document.mapBlock || null) as MapBlock | null;
  const initialViewer = resolvePublishedViewer(document.viewer);

  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription || "");
  const [viewer, setViewer] = useState<PublishedViewerSettings>(initialViewer);
  const [layerMeta, setLayerMeta] = useState<Record<string, LayerEdit>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
    setTitle(initialTitle);
    setDescription(initialDescription || document.description || "");
    setViewer(resolvePublishedViewer(document.viewer));
    const next: Record<string, LayerEdit> = {};
    for (const [index, ov] of (document.overlays || []).entries()) {
      const discovered = collectOverlayFields(ov.data);
      const allFields =
        ov.inspect?.allFields?.length
          ? [...new Set([...ov.inspect.allFields, ...discovered])]
          : discovered;
      const visibleFields =
        ov.inspect?.visibleFields !== undefined
          ? [...ov.inspect.visibleFields]
          : [...allFields];
      next[ov.id] = {
        title: ov.title || overlayDisplayTitle(ov, mapBlock, index),
        description: ov.description || "",
        inspectEnabled: ov.inspect?.enabled !== false && ov.kind !== "markers",
        displayField: ov.inspect?.displayField || "",
        visibleFields,
        allFields,
        fieldAliases: ov.inspect?.fieldAliases || {},
      };
    }
    setLayerMeta(next);
    setError(null);
    setSavedMsg(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, publicationId, initialTitle, initialDescription, document, mapBlock]);

  const metadataKeys = useMemo(
    () =>
      [
        ["author", "Author"],
        ["published", "Published"],
        ["dataModified", "Data updated"],
        ["description", "Description"],
      ] as const,
    [],
  );

  async function save() {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const overlays = (document.overlays || []).map((ov) => {
        const edit = layerMeta[ov.id];
        const inspect: PublishedOverlayInspect = {
          ...(ov.inspect || {}),
          enabled: edit ? edit.inspectEnabled : ov.inspect?.enabled !== false,
          displayField: edit?.displayField || ov.inspect?.displayField || null,
          fieldAliases: edit?.fieldAliases || ov.inspect?.fieldAliases,
          allFields: edit?.allFields || ov.inspect?.allFields,
          visibleFields: edit?.visibleFields ?? ov.inspect?.visibleFields,
        };
        return {
          id: ov.id,
          title: edit?.title?.trim() || ov.title || null,
          description: edit?.description?.trim() || null,
          inspect,
        };
      });
      const nextDocument = {
        title: title.trim() || initialTitle,
        description: description.trim() || null,
        keepLive: false,
        viewer,
        overlays,
      };
      const res = await fetch(`/api/exports/publications/${publicationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextDocument.title,
          description: nextDocument.description,
          document: nextDocument,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Could not save publish settings",
        );
      }
      setSavedMsg("Saved");
      onSaved?.();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save publish settings",
      );
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <FixedCenterPane
      title="Manage Publish"
      onClose={onClose}
      footer={
        <>
          <a
            href={`/m/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mr-auto rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
          >
            Open Map
          </a>
          <button
            type="button"
            className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
            style={{ background: "var(--accent-gradient)" }}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium text-zinc-500">
              Title
            </span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-medium text-zinc-500">
              Description
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Shown in About when enabled"
              className="w-full resize-none rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
            />
          </label>


          <div>
            <p className="mb-1.5 text-[10px] font-medium text-zinc-500">
              Details Pane
            </p>
            <div className="flex gap-1.5">
              {(
                [
                  ["left", "Left"],
                  ["right", "Right"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewer((v) => ({ ...v, paneSide: id }))}
                  className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] ${
                    viewer.paneSide === id
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[10px] font-medium text-zinc-500">
              Legend Placement
            </span>
            <select
              value={viewer.legendPlacement || "map"}
              onChange={(e) =>
                setViewer((v) => ({
                  ...v,
                  legendPlacement: e.target.value as PublishedLegendPlacement,
                }))
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px]"
            >
              <option value="map">On Map (toggle + pager)</option>
              <option value="pane">In Details Pane Only</option>
              <option value="both">Map And Pane</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>

          <div className="space-y-1.5">
            <p className="text-[10px] font-medium text-zinc-500">Map Chrome</p>
            {(
              [
                ["showZoom", "Zoom + / − / Fit"],
                ["showRuler", "Scale / Ruler"],
                ["showCredits", "Credits"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 text-[11px] text-zinc-700"
              >
                <input
                  type="checkbox"
                  checked={viewer[key] !== false}
                  onChange={(e) =>
                    setViewer((v) => ({ ...v, [key]: e.target.checked }))
                  }
                  className="accent-[var(--accent)]"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-medium text-zinc-500">
              About Metadata
            </p>
            {metadataKeys.map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 text-[11px] text-zinc-700"
              >
                <input
                  type="checkbox"
                  checked={
                    (viewer.metadata?.[key as keyof PublishedMetadataVisibility] ??
                      DEFAULT_PUBLISHED_VIEWER.metadata[key]) !== false
                  }
                  onChange={(e) =>
                    setViewer((v) => ({
                      ...v,
                      metadata: {
                        ...DEFAULT_PUBLISHED_VIEWER.metadata,
                        ...v.metadata,
                        [key]: e.target.checked,
                      },
                    }))
                  }
                  className="accent-[var(--accent)]"
                />
                Show {label}
              </label>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-medium text-zinc-500">
              Layers
            </p>
            <div className="space-y-1.5">
              {(document.overlays || []).map((ov, index) => {
                const openRow = Boolean(expanded[ov.id]);
                const meta = layerMeta[ov.id] || {
                  title: overlayDisplayTitle(ov, mapBlock, index),
                  description: "",
                  inspectEnabled: ov.kind !== "markers",
                  displayField: "",
                  visibleFields: [],
                  allFields: [],
                  fieldAliases: {},
                };
                return (
                  <div
                    key={ov.id}
                    className="rounded-lg border border-zinc-200 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((c) => ({ ...c, [ov.id]: !openRow }))
                      }
                      className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[11px] font-medium text-zinc-800"
                    >
                      <span className="truncate">{meta.title}</span>
                      <span className="text-[10px] font-normal text-zinc-400">
                        {ov.kind === "markers" ? "Markers" : "Layer"}
                      </span>
                    </button>
                    {openRow ? (
                      <div className="space-y-2 border-t border-zinc-100 px-2.5 py-2">
                        <input
                          value={meta.title}
                          onChange={(e) =>
                            setLayerMeta((c) => ({
                              ...c,
                              [ov.id]: { ...meta, title: e.target.value },
                            }))
                          }
                          placeholder="Layer name"
                          className="w-full rounded border border-zinc-200 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                        />
                        <textarea
                          value={meta.description}
                          onChange={(e) =>
                            setLayerMeta((c) => ({
                              ...c,
                              [ov.id]: {
                                ...meta,
                                description: e.target.value,
                              },
                            }))
                          }
                          rows={2}
                          placeholder="Layer description"
                          className="w-full resize-none rounded border border-zinc-200 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                        />
                        {ov.kind !== "markers" ? (
                          <>
                            <label className="flex items-center gap-2 text-[11px] text-zinc-700">
                              <input
                                type="checkbox"
                                checked={meta.inspectEnabled}
                                onChange={(e) =>
                                  setLayerMeta((c) => ({
                                    ...c,
                                    [ov.id]: {
                                      ...meta,
                                      inspectEnabled: e.target.checked,
                                    },
                                  }))
                                }
                                className="accent-[var(--accent)]"
                              />
                              Allow Feature Click Inspect
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-zinc-500">
                                Display Field (Feature Title)
                              </span>
                              <select
                                value={meta.displayField}
                                onChange={(e) =>
                                  setLayerMeta((c) => ({
                                    ...c,
                                    [ov.id]: {
                                      ...meta,
                                      displayField: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="">Auto</option>
                                {meta.allFields.map((field) => (
                                  <option key={field} value={field}>
                                    {fieldLabel(field, meta.fieldAliases, {
                                      useAlias: true,
                                    })}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div>
                              <div className="mb-1 flex items-center justify-between">
                                <span className="text-[10px] text-zinc-500">
                                  Visible Fields
                                </span>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    className="text-[9px] font-medium text-[var(--accent)]"
                                    onClick={() =>
                                      setLayerMeta((c) => ({
                                        ...c,
                                        [ov.id]: {
                                          ...meta,
                                          visibleFields: [...meta.allFields],
                                        },
                                      }))
                                    }
                                  >
                                    All
                                  </button>
                                  <button
                                    type="button"
                                    className="text-[9px] font-medium text-zinc-400"
                                    onClick={() =>
                                      setLayerMeta((c) => ({
                                        ...c,
                                        [ov.id]: {
                                          ...meta,
                                          visibleFields: [],
                                        },
                                      }))
                                    }
                                  >
                                    None
                                  </button>
                                </div>
                              </div>
                              <div className="no-scrollbar max-h-40 space-y-1 overflow-y-auto rounded border border-zinc-100 bg-zinc-50/80 p-1.5">
                                {meta.allFields.length ? (
                                  meta.allFields.map((field) => {
                                    const checked =
                                      meta.visibleFields.includes(field);
                                    return (
                                      <label
                                        key={field}
                                        className="flex items-center gap-2 rounded px-1.5 py-1 text-[10px] text-zinc-700 hover:bg-white"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) => {
                                            const next = e.target.checked
                                              ? [...meta.visibleFields, field]
                                              : meta.visibleFields.filter(
                                                  (f) => f !== field,
                                                );
                                            setLayerMeta((c) => ({
                                              ...c,
                                              [ov.id]: {
                                                ...meta,
                                                visibleFields: next,
                                              },
                                            }));
                                          }}
                                          className="accent-[var(--accent)]"
                                        />
                                        <span className="min-w-0 truncate">
                                          {fieldLabel(field, meta.fieldAliases, {
                                            useAlias: true,
                                          })}
                                        </span>
                                        <span className="ml-auto shrink-0 font-mono text-[9px] text-zinc-400">
                                          {field}
                                        </span>
                                      </label>
                                    );
                                  })
                                ) : (
                                  <p className="px-1.5 py-1 text-[10px] text-zinc-400">
                                    No fields discovered yet — re-publish to
                                    refresh attributes.
                                  </p>
                                )}
                              </div>
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {error ? (
            <p className="text-[10px] text-red-600">{error}</p>
          ) : null}
          {savedMsg ? (
            <p className="text-[10px] text-emerald-600">{savedMsg}</p>
          ) : null}
        </div>
    </FixedCenterPane>
  );
}
