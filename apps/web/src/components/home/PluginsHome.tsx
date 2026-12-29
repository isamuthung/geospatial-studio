"use client";

import { Loader2, MoreHorizontal, RefreshCw } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { PluginMark, pluginAccentStyle } from "@/components/workspace/plugins/PluginMark";
import {
  defaultText,
  outputKindLabel,
  parameterGroups,
  slotKindLabel,
} from "@/lib/plugin-home-detail";
import {
  addPlugin,
  disconnectPlugin,
  fetchPluginCatalog,
  pluginStatusLabel,
  refreshPluginManifest,
  removePlugin,
  testPluginConnection,
  type PluginCatalogItem,
  type PluginOutput,
  type PluginParameter,
  type PluginSlot,
  type PluginUi,
} from "@/lib/plugins";

function slotsRequiredFirst(slots: PluginSlot[]): PluginSlot[] {
  return [...slots].sort((a, b) => Number(b.required) - Number(a.required));
}

function radiusText(radius: number | null): string {
  if (radius == null) return "Context uses the project study area.";
  return `Context radius ${radius} m.`;
}

function refreshedLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function staySentence(runs: number, projects: number): string {
  const runWord = runs === 1 ? "past run" : "past runs";
  const projectWord = projects === 1 ? "project" : "projects";
  const verb = runs === 1 && projects === 1 ? "stays" : "stay";
  return `Hidden for everyone. ${runs} ${runWord} in ${projects} ${projectWord} ${verb} viewable. Re-add it by URL to restore.`;
}

export function PluginsHome() {
  const [plugins, setPlugins] = useState<PluginCatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addUrl, setAddUrl] = useState("");
  const [addSecret, setAddSecret] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addNotice, setAddNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchPluginCatalog()
        .then((rows) => {
          if (cancelled) return;
          setPlugins(rows);
          setLoaded(true);
          setSelectedId((current) => current ?? rows[0]?.id ?? null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : "Could not load plug-ins");
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return plugins;
    return plugins.filter((plugin) =>
      `${plugin.name} ${plugin.slug} ${plugin.description}`.toLowerCase().includes(q),
    );
  }, [plugins, query]);

  const selected = shown.find((plugin) => plugin.id === selectedId) ?? shown[0] ?? null;

  function replace(next: PluginCatalogItem) {
    setPlugins((rows) => rows.map((row) => (row.id === next.id ? next : row)));
    setSelectedId(next.id);
  }

  function moveSelection(from: number, delta: number) {
    const next = shown[from + delta];
    if (!next) return;
    setSelectedId(next.id);
    window.setTimeout(() => {
      listRef.current?.querySelector<HTMLButtonElement>(`[data-plugin-id="${next.id}"]`)?.focus();
    }, 0);
  }

  if (error) {
    return <p className="px-5 py-6 text-[13px] text-zinc-600">{error}</p>;
  }

  return (
    <div className="plugin-pane plugin-home px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search Plug-Ins"
          aria-label="Search Plug-Ins"
          className="h-8 w-full max-w-md rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)] outline-none focus:border-[var(--pp-fg)]"
        />
        <button
          type="button"
          onClick={() => {
            setAdding((open) => !open);
            setAddNotice(null);
          }}
          className="h-8 rounded bg-[var(--pp-fg)] px-3 text-[12px] font-medium text-[var(--pp-bg)]"
        >
          Add Plug-In by URL
        </button>
      </div>
      {adding ? (
        <form
          className="mt-3 flex max-w-xl flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setAddBusy(true);
            setAddNotice(null);
            void addPlugin(addUrl, addSecret)
              .then((plugin) => {
                setPlugins((rows) => {
                  const rest = rows.filter((row) => row.id !== plugin.id);
                  return [...rest, plugin].sort((a, b) => a.name.localeCompare(b.name));
                });
                setSelectedId(plugin.id);
                setAddUrl("");
                setAddSecret("");
                setAdding(false);
              })
              .catch((err: unknown) => {
                setAddNotice(err instanceof Error ? err.message : "Could not add the plug-in");
              })
              .finally(() => setAddBusy(false));
          }}
        >
          <label className="text-[12px] text-[var(--pp-muted)]">
            Base URL
            <input
              value={addUrl}
              onChange={(event) => setAddUrl(event.target.value)}
              placeholder="https://example.com"
              className="mt-1 h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
            />
          </label>
          <label className="text-[12px] text-[var(--pp-muted)]">
            Secret
            <input
              type="password"
              value={addSecret}
              autoComplete="off"
              onChange={(event) => setAddSecret(event.target.value)}
              className="mt-1 h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
            />
          </label>
          <button
            type="submit"
            disabled={addBusy || !addUrl.trim() || !addSecret.trim()}
            className="h-8 w-fit rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
          >
            Fetch Manifest
          </button>
          {addNotice ? <p className="text-[13px] text-[var(--pp-fg)]">{addNotice}</p> : null}
        </form>
      ) : null}
      {!loaded ? (
        <div
          className="mt-6 flex min-h-48 items-center justify-center gap-2 text-[13px] text-[var(--pp-muted)]"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
          Loading Plug-Ins
        </div>
      ) : (
      <div className="plugin-home-split mt-3">
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Plug-Ins"
          className="plugin-home-cards"
        >
          {shown.map((plugin, index) => (
            <li key={plugin.id} className="h-full">
              <button
                type="button"
                role="option"
                data-plugin-id={plugin.id}
                aria-selected={selected?.id === plugin.id}
                onClick={() => setSelectedId(plugin.id)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    moveSelection(index, 1);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    moveSelection(index, -1);
                  }
                }}
                className={`flex h-full min-h-[6.75rem] w-full flex-col rounded-md border px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pp-fg)] ${
                  selected?.id === plugin.id
                    ? "border-[var(--pp-fg)] bg-[var(--pp-card)] shadow-sm"
                    : "border-[var(--pp-border)] bg-[var(--pp-card)] hover:border-[var(--pp-fg)]"
                }`}
                style={pluginAccentStyle(plugin.manifest?.icon)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <PluginMark icon={plugin.manifest?.icon} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--pp-fg)]">
                    {plugin.name}
                  </span>
                  <StatusBadge status={plugin.status} />
                </span>
                <span className="mt-1 truncate text-[11px] text-[var(--pp-muted)]">
                  {plugin.slug}
                  {" · "}
                  {plugin.pluginVersion || "—"}
                </span>
                <span
                  className="mt-1 line-clamp-2 min-h-10 text-[12px] leading-5 text-[var(--pp-muted)]"
                  title={plugin.description || undefined}
                >
                  {plugin.description || "\u00a0"}
                </span>
              </button>
            </li>
          ))}
          {loaded && shown.length === 0 ? (
            <li className="text-[13px] text-[var(--pp-muted)]">No Plug-Ins Match</li>
          ) : null}
        </ul>
        {selected ? (
          <PluginDetail
            key={selected.id}
            plugin={selected}
            onChange={replace}
            onRemoved={(id) => {
              setPlugins((rows) => rows.filter((row) => row.id !== id));
              setSelectedId((current) => (current === id ? null : current));
            }}
          />
        ) : null}
      </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: PluginCatalogItem["status"] }) {
  return (
    <span className="shrink-0 rounded-full border border-[var(--pp-border)] bg-[var(--pp-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--pp-muted)]">
      {pluginStatusLabel(status)}
    </span>
  );
}

function PluginDetail({
  plugin,
  onChange,
  onRemoved,
}: {
  plugin: PluginCatalogItem;
  onChange: (next: PluginCatalogItem) => void;
  onRemoved: (id: string) => void;
}) {
  const [baseUrl, setBaseUrl] = useState(plugin.baseUrl || plugin.defaultBaseUrl);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<"disconnect" | "remove" | null>(null);
  const [impact, setImpact] = useState<{ runs: number; projects: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const connected = plugin.status === "connected" && plugin.manifest;
  const meta = [
    plugin.slug,
    plugin.pluginVersion || "—",
    plugin.contractVersion || "—",
    refreshedLabel(plugin.manifestFetchedAt),
  ].join(" · ");

  async function onTest() {
    setBusy(true);
    setNotice(null);
    try {
      const next = await testPluginConnection(plugin.id, baseUrl, secret);
      onChange(next);
      setSecret("");
      setNotice(next.status === "connected" ? null : next.statusMessage);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not test the connection");
    } finally {
      setBusy(false);
    }
  }

  async function onRefresh() {
    setBusy(true);
    setNotice(null);
    try {
      const next = await refreshPluginManifest(plugin.id);
      onChange(next);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not refresh the manifest");
    } finally {
      setBusy(false);
    }
  }

  async function onDisconnect() {
    setBusy(true);
    setNotice(null);
    try {
      const next = await disconnectPlugin(plugin.id);
      onChange(next);
      setBaseUrl(next.defaultBaseUrl);
      setSecret("");
      setConfirm(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not disconnect");
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    setBusy(true);
    setNotice(null);
    try {
      await removePlugin(plugin.id);
      onRemoved(plugin.id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not remove the plug-in");
      setBusy(false);
      setConfirm(null);
    }
  }

  function askRemove() {
    setMenu(false);
    setImpact({
      runs: plugin.pastRunCount ?? 0,
      projects: plugin.pastProjectCount ?? 0,
    });
    setConfirm("remove");
    void fetchPluginCatalog()
      .then((rows) => {
        const fresh = rows.find((row) => row.id === plugin.id);
        if (!fresh) return;
        setImpact({
          runs: fresh.pastRunCount ?? 0,
          projects: fresh.pastProjectCount ?? 0,
        });
      })
      .catch(() => undefined);
  }

  return (
    <section className="rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <PluginMark icon={plugin.manifest?.icon} />
          <h2 className="truncate text-sm font-semibold text-[var(--pp-fg)]">{plugin.name}</h2>
          <StatusBadge status={plugin.status} />
          {plugin.model ? (
            <InfoTip label={`${plugin.name} model`}>
              <p>Model {plugin.model.version || "—"}</p>
              {plugin.model.trainedOn ? <p>{plugin.model.trainedOn}</p> : null}
              {plugin.model.validationSummary ? <p>{plugin.model.validationSummary}</p> : null}
            </InfoTip>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy || plugin.status === "not_connected"}
            onClick={() => void onRefresh()}
            className="inline-flex h-7 items-center gap-1 rounded bg-[var(--pp-fg)] px-2 text-[12px] font-medium text-[var(--pp-bg)] disabled:opacity-50"
          >
            <RefreshCw className="size-3.5" strokeWidth={1.75} />
            Refresh Manifest
          </button>
          <button
            type="button"
            disabled={busy || plugin.status === "not_connected"}
            onClick={() => setConfirm("disconnect")}
            className="h-7 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
          >
            Disconnect
          </button>
          {plugin.removable ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-label="More actions"
                aria-expanded={menu}
                aria-haspopup="menu"
                onClick={() => setMenu((open) => !open)}
                className="inline-flex size-7 items-center justify-center rounded border border-[var(--pp-border)] text-[var(--pp-fg)] hover:bg-[var(--pp-hover)]"
              >
                <MoreHorizontal className="size-4" strokeWidth={1.75} />
              </button>
              {menu ? (
                <div
                  role="menu"
                  className="absolute right-0 top-8 z-20 w-36 rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] py-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={askRemove}
                    className="block w-full px-3 py-1.5 text-left text-[12px] text-[var(--pp-fg)] hover:bg-[var(--pp-hover)]"
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <p className="mt-1 truncate text-[11px] text-[var(--pp-muted)]" title={meta}>
        {meta}
      </p>
      {plugin.description ? <ClampText text={plugin.description} /> : null}
      {notice ? <p className="mt-2 text-[12px] text-[var(--pp-fg)]">{notice}</p> : null}
      {connected && plugin.manifest ? (
        <ManifestSections manifest={plugin.manifest} />
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void onTest();
          }}
        >
          <label className="block text-[12px] text-[var(--pp-muted)]">
            Base URL
            <input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              className="mt-1 h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-bg)] px-2 text-[13px] text-[var(--pp-fg)] outline-none focus:border-[var(--pp-fg)]"
            />
          </label>
          <label className="block text-[12px] text-[var(--pp-muted)]">
            Secret
            <input
              type="password"
              value={secret}
              autoComplete="off"
              onChange={(event) => setSecret(event.target.value)}
              className="mt-1 h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-bg)] px-2 text-[13px] text-[var(--pp-fg)] outline-none focus:border-[var(--pp-fg)]"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !baseUrl.trim() || !secret.trim()}
            className="h-7 rounded bg-[var(--pp-fg)] px-2.5 text-[12px] font-medium text-[var(--pp-bg)] disabled:opacity-50"
          >
            Test Connection
          </button>
        </form>
      )}
      {confirm === "disconnect" ? (
        <ConfirmDialog
          title="Disconnect"
          body="This removes only your connection, the URL and secret. The plug-in stays listed as Not Connected. Past runs and results stay viewable."
          confirmLabel="Disconnect"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void onDisconnect()}
        />
      ) : null}
      {confirm === "remove" && impact ? (
        <ConfirmDialog
          title="Remove"
          body={staySentence(impact.runs, impact.projects)}
          confirmLabel="Remove"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void onRemove()}
        />
      ) : null}
    </section>
  );
}

function ClampText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const timer = window.setTimeout(() => {
      setOverflows(el.scrollHeight > el.clientHeight + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [text, open]);

  return (
    <div className="mt-2">
      <p
        ref={ref}
        className={`text-[12px] leading-5 text-[var(--pp-fg)] ${open ? "" : "line-clamp-3"}`}
      >
        {text}
      </p>
      {overflows || open ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="mt-0.5 text-[12px] font-medium text-[var(--pp-fg)] underline underline-offset-2"
        >
          {open ? "Show Less" : "Show More"}
        </button>
      ) : null}
    </div>
  );
}

function ManifestSections({
  manifest,
}: {
  manifest: NonNullable<PluginCatalogItem["manifest"]>;
}) {
  const sections = [
    manifest.inputs.length ? { id: "slots", label: "Slots" } : null,
    manifest.parameters.length ? { id: "parameters", label: "Parameters" } : null,
    manifest.outputs.length ? { id: "outputs", label: "Outputs" } : null,
  ].filter((section): section is { id: string; label: string } => section !== null);
  const [tab, setTab] = useState(sections[0]?.id ?? "slots");
  const current = sections.some((section) => section.id === tab) ? tab : sections[0]?.id;

  if (!sections.length) return null;

  return (
    <div className="mt-3">
      <div role="tablist" aria-label="Manifest" className="flex border-b border-[var(--pp-border)]">
        {sections.map((section) => {
          const on = section.id === current;
          return (
            <button
              key={section.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(section.id)}
              className={`-mb-px border-b-2 px-2.5 py-1.5 text-xs font-medium ${
                on
                  ? "border-sky-600 text-[var(--pp-fg)]"
                  : "border-transparent text-[var(--pp-muted)] hover:text-[var(--pp-fg)]"
              }`}
            >
              {section.label}
            </button>
          );
        })}
      </div>
      <div className="pt-1" role="tabpanel">
        {current === "slots" ? <SlotRows slots={manifest.inputs} /> : null}
        {current === "parameters" ? (
          <ParameterRows parameters={manifest.parameters} tabs={manifest.ui?.tabs} />
        ) : null}
        {current === "outputs" ? <OutputRows outputs={manifest.outputs} /> : null}
      </div>
    </div>
  );
}

function SlotRows({ slots }: { slots: PluginSlot[] }) {
  return (
    <ul>
      {slotsRequiredFirst(slots).map((slot) => (
        <li
          key={slot.key}
          className="flex items-center gap-2 border-b border-[var(--pp-border)] py-1.5 text-[12px]"
        >
          <span className="min-w-0 flex-1 truncate font-medium text-[var(--pp-fg)]" title={slot.label}>
            {slot.shortLabel || slot.label}
          </span>
          <span className="rounded border border-[var(--pp-border)] px-1.5 py-px text-[10px] font-medium text-[var(--pp-muted)]">
            {slot.required ? "Required" : "Optional"}
          </span>
          <span className="rounded border border-[var(--pp-border)] bg-[var(--pp-bg)] px-1.5 py-px text-[10px] font-medium text-[var(--pp-fg)]">
            {slotKindLabel(slot)}
          </span>
          <InfoTip label={`${slot.label} details`}>
            <SlotTip slot={slot} />
          </InfoTip>
        </li>
      ))}
    </ul>
  );
}

function SlotTip({ slot }: { slot: PluginSlot }) {
  return (
    <div className="space-y-1">
      {slot.description ? <p>{slot.description}</p> : null}
      <p>{radiusText(slot.contextRadiusM)}</p>
      {slot.fieldRoles.length ? (
        <ul>
          {slot.fieldRoles.map((role) => (
            <li key={role.key}>
              {role.label} ({role.type}
              {role.required ? ", required" : ", optional"})
            </li>
          ))}
        </ul>
      ) : null}
      {slot.profiles?.length ? (
        <p>Profiles: {slot.profiles.map((profile) => profile.shortLabel || profile.label).join(", ")}</p>
      ) : null}
    </div>
  );
}

function ParameterRows({
  parameters,
  tabs,
}: {
  parameters: PluginParameter[];
  tabs: PluginUi["tabs"] | null | undefined;
}) {
  const groups = parameterGroups(parameters, tabs);
  return (
    <div>
      {groups.map((group) => (
        <div key={group.id}>
          <h3 className="px-0.5 pt-2 text-[11px] font-medium text-[var(--pp-muted)]">{group.label}</h3>
          <ul>
            {group.parameters.map((parameter) => {
              const shown = defaultText(parameter.default);
              const tip = parameterTip(parameter);
              return (
                <li
                  key={parameter.key}
                  className="flex items-center gap-2 border-b border-[var(--pp-border)] py-1.5 text-[12px]"
                >
                  <span
                    className="min-w-0 flex-1 truncate font-medium text-[var(--pp-fg)]"
                    title={parameter.label}
                  >
                    {parameter.shortLabel || parameter.label}
                  </span>
                  <span className="shrink-0 text-[var(--pp-muted)]">{parameter.type}</span>
                  <span className="max-w-36 truncate text-[var(--pp-muted)]" title={shown}>
                    {shown}
                  </span>
                  {tip ? <InfoTip label={`${parameter.label} help`}>{tip}</InfoTip> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function parameterTip(parameter: PluginParameter): string | null {
  const parts: string[] = [];
  if (parameter.help) parts.push(parameter.help);
  if (parameter.min != null || parameter.max != null) {
    parts.push(`Range ${parameter.min ?? "—"} to ${parameter.max ?? "—"}.`);
  }
  return parts.length ? parts.join(" ") : null;
}

function OutputRows({ outputs }: { outputs: PluginOutput[] }) {
  return (
    <ul>
      {outputs.map((output) => (
        <li
          key={output.key}
          className="flex items-center gap-2 border-b border-[var(--pp-border)] py-1.5 text-[12px]"
        >
          <span className="min-w-0 flex-1 truncate font-medium text-[var(--pp-fg)]">
            {output.label || output.key}
          </span>
          <span className="rounded border border-[var(--pp-border)] bg-[var(--pp-bg)] px-1.5 py-px text-[10px] font-medium text-[var(--pp-fg)]">
            {outputKindLabel(output.kind, output.geometry)}
          </span>
          {output.units ? <span className="text-[var(--pp-muted)]">{output.units}</span> : null}
          {output.description ? (
            <InfoTip label={`${output.label || output.key} details`}>{output.description}</InfoTip>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[500] flex items-center justify-center bg-zinc-900/25 p-6"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="plugin-pane w-full max-w-md rounded-lg border border-[var(--pp-border)] p-4 shadow-xl"
      >
        <h3 id={titleId} className="text-sm font-semibold">
          {title}
        </h3>
        <p className="mt-2 text-[13px] leading-5">{body}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="h-8 rounded bg-[var(--pp-fg)] px-3 text-[12px] font-medium text-[var(--pp-bg)] disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
