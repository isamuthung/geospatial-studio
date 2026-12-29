"use client";

import {
  Archive,
  Check,
  FolderPlus,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { readApiDetail } from "@/lib/api-detail";
import { applyListSelection } from "@/lib/range-selection";
import {
  OpeningCoverLink,
  OpeningProjectOverlay,
} from "@/components/home/OpeningProjectOverlay";
import { useHomeOpeningLock } from "@/components/home/useHomeOpeningLock";
import type { Project, ProjectGroup } from "@/lib/projects";
import { formatDate, formatProjectMode } from "@/lib/projects";
import { removeExportsForProject } from "@/lib/export-library";
import { purgeWorkflowsForProject } from "@/lib/workflow-library";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";

function estimatedProjectStorage(project: Project): string {
  const featureCount =
    typeof project.feature_count_total === "number"
      ? Math.max(0, project.feature_count_total)
      : (project.layers || []).reduce(
          (total, layer) => total + Math.max(0, layer.feature_count || 0),
          0,
        );
  if (featureCount === 0) return "0 KB";

  const kilobytes = featureCount * 0.8;
  if (kilobytes < 1024) {
    return `${Math.max(0.1, kilobytes).toFixed(1)} KB`;
  }
  const megabytes = kilobytes / 1024;
  // Past 1 GB, MB stops being easy to scan (1024.0 MB → 1.0 GB).
  if (megabytes < 1024) {
    return `${megabytes.toFixed(1)} MB`;
  }
  return `${(megabytes / 1024).toFixed(1)} GB`;
}

export function ProjectList({
  projects: initialProjects,
  groups: initialGroups,
  archivedProjects: initialArchivedProjects = [],
  archivedGroups: initialArchivedGroups = [],
  initialFilter = "all",
  newProjectHref,
  onRefresh,
}: {
  projects: Project[];
  groups: ProjectGroup[];
  archivedProjects?: Project[];
  archivedGroups?: ProjectGroup[];
  initialFilter?: string;
  newProjectHref?: string;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [nameError, setNameError] = useState<string | null>(null);
  const selectAnchorRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState(initialProjects);
  const [groups, setGroups] = useState(initialGroups);
  const [archivedProjects, setArchivedProjects] = useState(
    initialArchivedProjects,
  );
  const [archivedGroups, setArchivedGroups] = useState(initialArchivedGroups);
  const [filterGroupId, setFilterGroupId] = useState<string>(initialFilter);
  const [menuProjectId, setMenuProjectId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [pendingRename, setPendingRename] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [creatingAtTop, setCreatingAtTop] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupBusyId, setGroupBusyId] = useState<string | null>(null);
  const newGroupInputRef = useRef<HTMLInputElement>(null);
  const openLock = useHomeOpeningLock();

  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menuGroupId, setMenuGroupId] = useState<string | null>(null);
  const [folderQuery, setFolderQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const folderQueryTrim = folderQuery.trim().toLowerCase();
  const searchExpanded = searchOpen || Boolean(folderQueryTrim);
  const shownGroups = folderQueryTrim
    ? groups.filter((g) => g.name.toLowerCase().includes(folderQueryTrim))
    : groups;

  async function renameProject() {
    if (!pendingRename || renameBusy) return;
    const name = renameDraft.trim();
    if (!name || name === pendingRename.name) return;
    setRenameBusy(true);
    setRenameError(null);
    try {
      const res = await fetch(`/api/projects/${pendingRename.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setRenameError(
          readApiDetail(data, "That Project Name Is Already Used"),
        );
        return;
      }
      const updated = data as { name?: string; updated_at?: string } | null;
      setProjects((list) =>
        list.map((row) =>
          row.id === pendingRename.id
            ? {
                ...row,
                name: updated?.name || name,
                updated_at: updated?.updated_at || row.updated_at,
              }
            : row,
        ),
      );
      setPendingRename(null);
      setRenameDraft("");
      setRenameError(null);
      router.refresh();
    } catch {
      setRenameError("Could Not Rename Project");
    } finally {
      setRenameBusy(false);
    }
  }

  function openProject(project: Project) {
    if (openLock.locked) return;
    setMenuProjectId(null);
    setMenuGroupId(null);
    openLock.start(project.name, project.id);
    router.push(`/project/${project.id}`);
  }

  function prefetchProject(id: string) {
    void router.prefetch(`/project/${id}`);
  }

  useEffect(() => {
    const id = window.setTimeout(() => setProjects(initialProjects), 0);
    return () => window.clearTimeout(id);
  }, [initialProjects]);

  useEffect(() => {
    const id = window.setTimeout(() => setGroups(initialGroups), 0);
    return () => window.clearTimeout(id);
  }, [initialGroups]);

  useEffect(() => {
    const id = window.setTimeout(
      () => setArchivedProjects(initialArchivedProjects),
      0,
    );
    return () => window.clearTimeout(id);
  }, [initialArchivedProjects]);

  useEffect(() => {
    const id = window.setTimeout(
      () => setArchivedGroups(initialArchivedGroups),
      0,
    );
    return () => window.clearTimeout(id);
  }, [initialArchivedGroups]);

  function knownFilter(id: string): boolean {
    if (id === "all" || id === "archived") return true;
    return groups.some((g) => g.id === id);
  }

  useEffect(() => {
    if (!knownFilter(filterGroupId)) {
      const id = window.setTimeout(() => setFilterGroupId("all"), 0);
      return () => window.clearTimeout(id);
    }
  }, [filterGroupId, groups]);

  function selectFolder(next: string) {
    setFilterGroupId(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "all") params.delete("folder");
    else params.set("folder", next);
    const qs = params.toString();
    router.replace(qs ? `/home?${qs}` : "/home", { scroll: false });
  }

  useEffect(() => {
    if (creatingAtTop) {
      window.setTimeout(() => newGroupInputRef.current?.focus(), 0);
    }
  }, [creatingAtTop]);

  useEffect(() => {
    if (renamingGroupId) {
      window.setTimeout(() => renameInputRef.current?.focus(), 0);
    }
  }, [renamingGroupId]);

  useEffect(() => {
    if (!searchExpanded) return;
    const id = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [searchExpanded]);

  const filtered = useMemo(() => {
    if (filterGroupId === "all" || filterGroupId === "archived") return projects;
    return projects.filter((p) => p.group_id === filterGroupId);
  }, [projects, filterGroupId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      for (const project of filtered.slice(0, 8)) {
        void router.prefetch(`/project/${project.id}`);
      }
    }, 400);
    return () => window.clearTimeout(id);
  }, [filtered, router]);

  const allSelected =
    filtered.length > 0 && filtered.every((p) => selected.has(p.id));
  const someSelected = selected.size > 0;

  function selectOne(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const orderedIds = filtered.map((project) => project.id);
    setSelected((prev) => {
      const next = applyListSelection(
        orderedIds,
        prev,
        id,
        mods,
        selectAnchorRef.current,
      );
      selectAnchorRef.current = next.anchorId;
      return next.selected;
    });
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(filtered.map((p) => p.id)));
  }

  function moveProjectsToArchive(ids: string[]) {
    const idSet = new Set(ids);
    const moving = projects.filter((p) => idSet.has(p.id));
    if (!moving.length) return;
    setProjects((list) => list.filter((p) => !idSet.has(p.id)));
    setArchivedProjects((list) => [...moving, ...list]);
  }

  async function archiveSelected() {
    if (!someSelected) return;
    setBusy(true);
    const ids = [...selected];
    try {
      await Promise.all(
        ids.map((id) =>
          fetch(`/api/projects/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ archived: true }),
          }),
        ),
      );
      moveProjectsToArchive(ids);
      setSelected(new Set());
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function createGroup(nameRaw: string, assignProjectId?: string) {
    const name = nameRaw.trim();
    if (!name) return null;
    setCreatingGroup(true);
    try {
      const res = await fetch("/api/projects/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setNameError(readApiDetail(data, "Could Not Create Folder"));
        return null;
      }
      setNameError(null);
      const g = (await res.json()) as ProjectGroup;
      setGroups((prev) =>
        [...prev, g].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setNewGroupName("");
      setCreatingAtTop(false);
      if (assignProjectId) {
        await setProjectGroup(assignProjectId, g.id);
      } else {
        setFilterGroupId(g.id);
        router.refresh();
      }
      return g;
    } finally {
      setCreatingGroup(false);
    }
  }

  async function setProjectGroup(projectId: string, groupId: string | null) {
    setBusy(true);
    setMenuProjectId(null);
    const prev = projects.find((p) => p.id === projectId);
    const nextName =
      groupId == null
        ? null
        : groups.find((g) => g.id === groupId)?.name || null;
    const vacatedId =
      prev?.group_id && prev.group_id !== groupId ? prev.group_id : null;
    const remainingInVacated = vacatedId
      ? projects.filter(
          (p) => p.id !== projectId && p.group_id === vacatedId,
        ).length
      : 0;
    // Optimistic UI so a brief API blip / refresh doesn't look like a failure.
    setProjects((list) =>
      list.map((p) =>
        p.id === projectId
          ? { ...p, group_id: groupId, group_name: nextName }
          : p,
      ),
    );
    setGroups((gs) =>
      gs.map((g) => {
        let count = g.project_count;
        if (prev?.group_id === g.id) count = Math.max(0, count - 1);
        if (groupId === g.id) count += 1;
        return count === g.project_count ? g : { ...g, project_count: count };
      }),
    );
    if (
      vacatedId &&
      remainingInVacated === 0 &&
      filterGroupId === vacatedId
    ) {
      setFilterGroupId("all");
    }
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          groupId ? { group_id: groupId } : { clear_group: true },
        ),
      });
      if (!res.ok) {
        setProjects(initialProjects);
        setGroups(initialGroups);
        return;
      }
      router.refresh();
    } catch {
      setProjects(initialProjects);
      setGroups(initialGroups);
    } finally {
      setBusy(false);
    }
  }

  async function archiveGroup(groupId: string) {
    setGroupBusyId(groupId);
    setMenuGroupId(null);
    try {
      await fetch(`/api/projects/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: true }),
      });
      const folder = groups.find((g) => g.id === groupId);
      const moving = projects.filter((p) => p.group_id === groupId);
      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      setProjects((list) => list.filter((p) => p.group_id !== groupId));
      if (folder) {
        setArchivedGroups((prev) => [folder, ...prev]);
      }
      if (moving.length) {
        setArchivedProjects((list) => [...moving, ...list]);
      }
      if (filterGroupId === groupId) selectFolder("all");
      router.refresh();
    } finally {
      setGroupBusyId(null);
    }
  }

  async function renameGroup(groupId: string, nameRaw: string) {
    const name = nameRaw.trim();
    if (!name) return;
    setGroupBusyId(groupId);
    try {
      const res = await fetch(`/api/projects/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setNameError(readApiDetail(data, "Could Not Rename Folder"));
        return;
      }
      setNameError(null);
      const g = (await res.json()) as ProjectGroup;
      setGroups((prev) =>
        prev
          .map((x) => (x.id === groupId ? { ...x, name: g.name } : x))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      setRenamingGroupId(null);
      setRenameValue("");
      router.refresh();
    } finally {
      setGroupBusyId(null);
    }
  }

  async function dissolveGroup(groupId: string) {
    setGroupBusyId(groupId);
    setMenuGroupId(null);
    const prevProjects = projects;
    const prevGroups = groups;
    const prevFilter = filterGroupId;
    // Optimistic: drop bubble and clear membership immediately.
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setProjects((list) =>
      list.map((p) =>
        p.group_id === groupId
          ? { ...p, group_id: null, group_name: null }
          : p,
      ),
    );
    if (filterGroupId === groupId) setFilterGroupId("all");
    try {
      const res = await fetch(`/api/projects/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dissolve: true }),
      });
      if (!(res.ok || res.status === 204)) {
        setProjects(prevProjects);
        setGroups(prevGroups);
        setFilterGroupId(prevFilter);
        return;
      }
      router.refresh();
    } catch {
      setProjects(prevProjects);
      setGroups(prevGroups);
      setFilterGroupId(prevFilter);
    } finally {
      setGroupBusyId(null);
    }
  }

  const screenLocked = openLock.locked;

  return (
    <div
      className={`mx-4 space-y-4 ${screenLocked ? "pointer-events-none select-none" : ""}`}
      aria-busy={screenLocked || undefined}
    >
      <OpeningProjectOverlay
        name={openLock.name}
        onCancel={openLock.clear}
      />
      {/* Group bubbles — no heavy chrome */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {groups.length > 0 ? (
          searchExpanded ? (
            <label className="relative w-[min(42vw,11rem)] shrink-0">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                ref={searchInputRef}
                value={folderQuery}
                onChange={(e) => setFolderQuery(e.target.value)}
                onBlur={() => {
                  if (!folderQuery.trim()) setSearchOpen(false);
                }}
                placeholder="Find Folder"
                aria-label="Find Folder"
                className="h-7 w-full rounded-full border border-zinc-200 bg-white pl-7 pr-2 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-[var(--accent)]"
              />
            </label>
          ) : (
            <button
              type="button"
              title="Find Folder"
              aria-label="Find Folder"
              onClick={() => setSearchOpen(true)}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-100/80 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-800"
            >
              <Search className="size-3.5" strokeWidth={2} />
            </button>
          )
        ) : null}
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GroupBubble
          active={filterGroupId === "all"}
          onClick={() => selectFolder("all")}
          label="All"
          count={projects.length}
        />
        {shownGroups.map((g) =>
          renamingGroupId === g.id ? (
            <form
              key={g.id}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2"
              onSubmit={(e) => {
                e.preventDefault();
                void renameGroup(g.id, renameValue);
              }}
            >
              <input
                ref={renameInputRef}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setRenamingGroupId(null);
                    setRenameValue("");
                  }
                }}
                className="w-28 bg-transparent px-1 text-[11px] font-medium text-[var(--accent)] outline-none"
              />
              <button
                type="submit"
                disabled={
                  groupBusyId === g.id ||
                  !renameValue.trim() ||
                  renameValue.trim() === g.name
                }
                className="inline-flex size-5 items-center justify-center rounded-full text-[var(--accent)] hover:bg-white disabled:opacity-40"
                title="Save name"
              >
                {groupBusyId === g.id ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Check className="size-3.5" strokeWidth={2} />
                )}
              </button>
              <button
                type="button"
                title="Cancel"
                onClick={() => {
                  setRenamingGroupId(null);
                  setRenameValue("");
                }}
                className="inline-flex size-5 items-center justify-center rounded-full text-zinc-400 hover:bg-white hover:text-zinc-700"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </form>
          ) : (
            <GroupBubble
              key={g.id}
              active={filterGroupId === g.id}
              onClick={() => selectFolder(g.id)}
              label={g.name}
              count={projects.filter((p) => p.group_id === g.id).length}
              busy={groupBusyId === g.id}
              menuOpen={menuGroupId === g.id}
              onMenuOpenChange={(open) => setMenuGroupId(open ? g.id : null)}
              onRename={() => {
                setMenuGroupId(null);
                setRenamingGroupId(g.id);
                setRenameValue(g.name);
              }}
              onUngroup={() => void dissolveGroup(g.id)}
              onArchive={() => void archiveGroup(g.id)}
            />
          ),
        )}

        <GroupBubble
          active={filterGroupId === "archived"}
          onClick={() => selectFolder("archived")}
          label="Archived"
          count={archivedProjects.length}
        />
        {creatingAtTop ? (
          <form
            className="inline-flex h-7 items-center gap-1 rounded-full bg-zinc-100/90 px-2"
            onSubmit={(e) => {
              e.preventDefault();
              void createGroup(newGroupName);
            }}
          >
            <input
              ref={newGroupInputRef}
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setCreatingAtTop(false);
                  setNewGroupName("");
                }
              }}
              placeholder="Folder Name"
              className="w-28 bg-transparent px-1 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400"
            />
            <button
              type="submit"
              disabled={creatingGroup || !newGroupName.trim()}
              className="inline-flex size-5 items-center justify-center rounded-full text-[var(--accent)] hover:bg-white disabled:opacity-40"
              title="Create Folder"
            >
              {creatingGroup ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Plus className="size-3.5" strokeWidth={2} />
              )}
            </button>
            <button
              type="button"
              title="Cancel"
              onClick={() => {
                setCreatingAtTop(false);
                setNewGroupName("");
              }}
              className="inline-flex size-5 items-center justify-center rounded-full text-zinc-400 hover:bg-white hover:text-zinc-700"
            >
              <X className="size-3" strokeWidth={2} />
            </button>
          </form>
        ) : (
          <button
            type="button"
            title="Start A Folder"
            onClick={() => setCreatingAtTop(true)}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-zinc-100/80 px-2.5 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-900"
          >
            <Plus className="size-3.5" strokeWidth={2} />
            Folder
          </button>
        )}
        </div>
        {filterGroupId !== "archived" && someSelected ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              title="Archive Selected"
              aria-label="Archive Selected"
              disabled={busy || screenLocked}
              onClick={() => void archiveSelected()}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-zinc-100/80 px-2.5 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-900 disabled:opacity-40"
            >
              <Archive className="size-3.5" strokeWidth={1.75} />
              Archive
            </button>
          </div>
        ) : null}
        </div>
        {newProjectHref ? (
          <OpeningCoverLink
            href={newProjectHref}
            title="Opening New Project"
            className="btn-accent"
          >
            New Project
          </OpeningCoverLink>
        ) : null}
      </div>
      {nameError ? (
        <p className="text-[11px] text-rose-700">{nameError}</p>
      ) : null}

      {filterGroupId === "archived" ? (
        <ArchivedList
          projects={archivedProjects}
          groups={archivedGroups}
          onRefresh={onRefresh}
        />
      ) : null}

      {filterGroupId !== "archived" ? (
      <div className="rounded-xl bg-white shadow-[0_1px_0_rgba(24,24,27,0.04)] ring-1 ring-zinc-200/70">
        <table className="w-full text-left text-xs">
          <thead className="text-zinc-500">
            <tr className="border-b border-zinc-100">
              <th className="w-10 px-3 py-2.5">
                <div className="flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected && !allSelected;
                    }}
                    onChange={toggleAll}
                    aria-label="Select all"
                    className="soft-check"
                  />
                </div>
              </th>
              <th className="px-3 py-2.5 font-medium">Name</th>
              <th className="px-3 py-2.5 font-medium">Folder</th>
              <th className="px-3 py-2.5 font-medium">Mode</th>
              <th className="px-3 py-2.5 font-medium">Storage</th>
              <th className="px-3 py-2.5 font-medium">Created</th>
              <th className="px-3 py-2.5 font-medium">Modified</th>
              <th className="w-10 px-3 py-2.5 font-medium" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const isOn = selected.has(p.id);
              return (
                <tr
                  key={p.id}
                  role="link"
                  tabIndex={screenLocked ? -1 : 0}
                  onPointerEnter={() => prefetchProject(p.id)}
                  onClick={(e) => {
                    if (e.shiftKey || e.ctrlKey || e.metaKey) {
                      selectOne(p.id, e);
                      return;
                    }
                    if (!screenLocked) openProject(p);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (!screenLocked) openProject(p);
                    }
                  }}
                  className="cursor-pointer border-b border-zinc-50 last:border-0 hover:bg-zinc-50/60"
                >
                  <td
                    className="px-3 py-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={() => {}}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectOne(p.id, e);
                        }}
                        aria-label={`Select ${p.name}`}
                        className="soft-check"
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-zinc-900">
                    <span className="inline-flex items-center gap-1.5">
                      {openLock.id === p.id ? (
                        <Loader2
                          className="size-3.5 shrink-0 animate-spin text-zinc-500"
                          strokeWidth={2}
                          aria-hidden
                        />
                      ) : null}
                      {p.name}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    {p.group_name || "—"}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    {formatProjectMode(p.mode)}
                  </td>
                  <td
                    className="px-3 py-2.5 text-zinc-500"
                    title="Estimated from stored project features"
                  >
                    {estimatedProjectStorage(p)}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    {formatDate(p.created_at)}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    {formatDate(p.updated_at)}
                  </td>
                  <td
                    className="relative px-3 py-2.5 text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ProjectRowMenu
                      open={menuProjectId === p.id}
                      onOpenChange={(open) =>
                        setMenuProjectId(open ? p.id : null)
                      }
                      groups={groups}
                      currentGroupId={p.group_id || null}
                      busy={busy || creatingGroup || screenLocked}
                      onAssign={(gid) => void setProjectGroup(p.id, gid)}
                      onCreateAndAssign={async (name) => {
                        await createGroup(name, p.id);
                      }}
                      onRename={() => {
                        setMenuProjectId(null);
                        setRenameDraft(p.name);
                        setRenameError(null);
                        setPendingRename({ id: p.id, name: p.name });
                      }}
                      onArchive={() => {
                        void archiveOne(p.id, router).then(() =>
                          moveProjectsToArchive([p.id]),
                        );
                      }}
                      onDelete={() => {
                        setMenuProjectId(null);
                        setPendingDelete({ id: p.id, name: p.name });
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 ? (
          <p className="px-3 py-10 text-center text-[12px] text-zinc-500">
            No Projects Here Yet.
          </p>
        ) : null}
      </div>
      ) : null}
      <DesignConfirmDialog
        open={Boolean(pendingRename)}
        title="Rename Project"
        confirmLabel={renameBusy ? "Renaming…" : "Rename"}
        cancelLabel="Cancel"
        danger={false}
        confirmDisabled={
          renameBusy ||
          !renameDraft.trim() ||
          renameDraft.trim() === pendingRename?.name
        }
        onCancel={() => {
          if (renameBusy) return;
          setPendingRename(null);
          setRenameError(null);
        }}
        onConfirm={() => {
          void renameProject();
        }}
        body={
          <label className="block">
            <span className="sr-only">Project name</span>
            <input
              value={renameDraft}
              autoFocus
              onChange={(event) => {
                setRenameDraft(event.target.value);
                if (renameError) setRenameError(null);
              }}
              className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[12px] text-zinc-900 outline-none focus:border-zinc-400"
            />
            {renameError ? (
              <span className="mt-1 block text-[11px] text-rose-700">
                {renameError}
              </span>
            ) : null}
          </label>
        }
      />
      <DesignConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete This Project?"
        message={
          pendingDelete
            ? `${pendingDelete.name} will be permanently deleted.`
            : undefined
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (!target) return;
          void fetch(`/api/projects/${target.id}`, { method: "DELETE" }).then(
            async (res) => {
              if (!(res.ok || res.status === 204)) return;
              purgeWorkflowsForProject(target.id);
              await removeExportsForProject(target.id);
              setProjects((list) => list.filter((p) => p.id !== target.id));
              setSelected((prev) => {
                const next = new Set(prev);
                next.delete(target.id);
                return next;
              });
              router.refresh();
            },
          );
        }}
      />
    </div>
  );
}

function GroupBubble({
  active,
  onClick,
  label,
  count,
  busy,
  menuOpen,
  onMenuOpenChange,
  onRename,
  onUngroup,
  onArchive,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  busy?: boolean;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  onRename?: () => void;
  onUngroup?: () => void;
  onArchive?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(
    null,
  );

  const hasActions = Boolean(onRename || onUngroup || onArchive);

  useEffect(() => {
    if (!menuOpen || !onMenuOpenChange) {
      const id = window.setTimeout(() => setMenuPos(null), 0);
      return () => window.clearTimeout(id);
    }
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      setMenuPos({ top: r.bottom + 4, left: r.left });
    }
    place();
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      onMenuOpenChange?.(false);
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [menuOpen, onMenuOpenChange]);

  const menu =
    menuOpen && menuPos && hasActions
      ? createPortal(
          <div
            ref={menuRef}
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-[80] min-w-[9.5rem] overflow-hidden rounded-lg bg-white py-1 text-[11px] shadow-lg ring-1 ring-zinc-200/80"
          >
            {onRename ? (
              <button
                type="button"
                className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={onRename}
              >
                Rename
              </button>
            ) : null}
            {onUngroup ? (
              <button
                type="button"
                className={`block w-full px-3 py-1.5 text-left hover:bg-zinc-50 ${
                  count === 0
                    ? "text-red-600 hover:bg-red-50"
                    : "text-zinc-700"
                }`}
                onClick={onUngroup}
              >
                {count === 0 ? "Delete Folder" : "Remove Folder"}
              </button>
            ) : null}
            {count > 0 && onArchive ? (
              <>
                <div className="my-1 h-px bg-zinc-100" />
                <button
                  type="button"
                  className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                  onClick={onArchive}
                >
                  Archive
                </button>
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={rootRef}
      className={`group/bubble inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full pl-2.5 pr-1 text-[11px] transition ${
        active
          ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
          : "bg-zinc-100/80 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 py-0.5 pr-1"
      >
        <span>{label}</span>
        <span
          className={active ? "text-[var(--accent-muted)]" : "text-zinc-400"}
        >
          {count}
        </span>
      </button>
      {hasActions ? (
        <button
          ref={btnRef}
          type="button"
          disabled={busy}
          title="Folder Actions"
          aria-label="Folder Actions"
          onClick={(e) => {
            e.stopPropagation();
            onMenuOpenChange?.(!menuOpen);
          }}
          className={`inline-flex size-5 items-center justify-center rounded-full transition disabled:opacity-50 ${
            menuOpen || active
              ? "text-[var(--accent-muted)] hover:bg-white/80 hover:text-[var(--accent)]"
              : "text-zinc-400 hover:bg-white/80 hover:text-zinc-700"
          }`}
        >
          {busy ? (
            <Loader2 className="size-2.5 animate-spin" />
          ) : (
            <MoreVertical className="size-3" strokeWidth={2} />
          )}
        </button>
      ) : null}
      {menu}
    </div>
  );
}

function ProjectRowMenu({
  open,
  onOpenChange,
  groups,
  currentGroupId,
  busy,
  onAssign,
  onCreateAndAssign,
  onRename,
  onArchive,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: ProjectGroup[];
  currentGroupId: string | null;
  busy: boolean;
  onAssign: (groupId: string | null) => void;
  onCreateAndAssign: (name: string) => Promise<void>;
  onRename: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => {
        setCreating(false);
        setName("");
        setMenuPos(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      setMenuPos({
        top: r.bottom + 4,
        right: Math.max(8, window.innerWidth - r.right),
      });
    }
    place();
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      onOpenChange(false);
    }
    function onScroll() {
      place();
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (creating) window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [creating]);

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            style={{ top: menuPos.top, right: menuPos.right }}
            className="fixed z-[80] w-52 overflow-hidden rounded-lg bg-white py-1 text-[11px] shadow-lg ring-1 ring-zinc-200/80"
          >
            <>
                <p className="px-3 py-1.5 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                  Add To Folder
                </p>
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                    onClick={() => onAssign(g.id)}
                  >
                    {g.name}
                    {currentGroupId === g.id ? (
                      <span className="ml-1 text-[var(--accent)]">✓</span>
                    ) : null}
                  </button>
                ))}
                {creating ? (
                  <form
                    className="mx-2 mt-1 mb-1 flex items-center gap-1 rounded-md bg-zinc-50 px-2 py-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!name.trim() || saving) return;
                      setSaving(true);
                      void onCreateAndAssign(name.trim()).finally(() => {
                        setSaving(false);
                        setCreating(false);
                        setName("");
                      });
                    }}
                  >
                    <input
                      ref={inputRef}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Folder Name"
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400"
                    />
                    <button
                      type="submit"
                      disabled={saving || !name.trim()}
                      className="text-[var(--accent)] disabled:opacity-40"
                      title="Create And Add"
                    >
                      {saving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <FolderPlus className="size-3.5" strokeWidth={1.75} />
                      )}
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                    onClick={() => setCreating(true)}
                  >
                    <Plus className="size-3" strokeWidth={2} />
                    New Folder…
                  </button>
                )}
                <div className="my-1 h-px bg-zinc-100" />
            </>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
              onClick={onRename}
            >
              <Pencil className="size-3.5" strokeWidth={1.75} />
              Rename
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
              onClick={onArchive}
            >
              <Archive className="size-3.5" strokeWidth={1.75} />
              Archive
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-50"
              onClick={onDelete}
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />
              Delete
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative inline-block text-left" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        title="Project actions"
        aria-label="Project actions"
        disabled={busy}
        onClick={() => onOpenChange(!open)}
        className="inline-flex size-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-50"
      >
        <MoreVertical className="size-3.5" strokeWidth={1.75} />
      </button>
      {menu}
    </div>
  );
}

async function archiveOne(
  projectId: string,
  router: ReturnType<typeof useRouter>,
) {
  await fetch(`/api/projects/${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived: true }),
  });
  router.refresh();
}

export function ArchivedList({
  projects,
  groups: initialGroups = [],
  onRefresh,
}: {
  projects: Project[];
  groups?: ProjectGroup[];
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState(initialGroups);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null,
  );
  const [pendingDeleteGroup, setPendingDeleteGroup] =
    useState<ProjectGroup | null>(null);
  const [deletingGroup, setDeletingGroup] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setGroups(initialGroups), 0);
    return () => window.clearTimeout(id);
  }, [initialGroups]);

  const allSelected = projects.length > 0 && selected.size === projects.length;
  const someSelected = selected.size > 0;
  const ids = useMemo(() => projects.map((p) => p.id), [projects]);
  const selectAnchorRef = useRef<string | null>(null);

  function selectOne(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    setSelected((prev) => {
      const next = applyListSelection(
        ids,
        prev,
        id,
        mods,
        selectAnchorRef.current,
      );
      selectAnchorRef.current = next.anchorId;
      return next.selected;
    });
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(ids));
  }

  async function restoreSelected() {
    if (!someSelected) return;
    setBusy(true);
    try {
      await Promise.all(
        [...selected].map((id) =>
          fetch(`/api/projects/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ archived: false }),
          }),
        ),
      );
      setSelected(new Set());
      router.refresh();
      onRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDeleteIds?.length) return;
    setBusy(true);
    try {
      const results = await Promise.all(
        pendingDeleteIds.map(async (id) => {
          const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
          return { id, ok: res.ok || res.status === 204 };
        }),
      );
      for (const { id, ok } of results) {
        if (!ok) continue;
        purgeWorkflowsForProject(id);
        await removeExportsForProject(id);
      }
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of pendingDeleteIds) next.delete(id);
        return next;
      });
      setPendingDeleteIds(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return;
    setDeletingGroup(true);
    try {
      const groupProjects = projects.filter(
        (p) => p.group_id === pendingDeleteGroup.id,
      );
      const res = await fetch(
        `/api/projects/groups/${pendingDeleteGroup.id}`,
        { method: "DELETE" },
      );
      if (res.ok || res.status === 204) {
        for (const p of groupProjects) {
          purgeWorkflowsForProject(p.id);
          await removeExportsForProject(p.id);
        }
        setGroups((prev) =>
          prev.filter((g) => g.id !== pendingDeleteGroup.id),
        );
        setPendingDeleteGroup(null);
        router.refresh();
      }
    } finally {
      setDeletingGroup(false);
    }
  }

  const deleteCount = pendingDeleteIds?.length ?? 0;

  return (
    <div className="space-y-4">
      {groups.length > 0 ? (
        <div className="space-y-2">
          <p className="px-0.5 text-[11px] font-medium text-zinc-500">
            Archived folders
          </p>
          <ul className="divide-y divide-zinc-100 rounded-xl bg-white ring-1 ring-zinc-200/70">
            {groups.map((g) => {
              const count = projects.filter((p) => p.group_id === g.id).length;
              return (
                <li
                  key={g.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-zinc-900">{g.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      {count} project{count === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <IconBtn
                      title="Restore Folder"
                      disabled={busy || deletingGroup}
                      onClick={() =>
                        void (async () => {
                          setBusy(true);
                          try {
                            await fetch(`/api/projects/groups/${g.id}`, {
                              method: "PATCH",
                              headers: {
                                "Content-Type": "application/json",
                              },
                              body: JSON.stringify({ archived: false }),
                            });
                            router.refresh();
                          } finally {
                            setBusy(false);
                          }
                        })()
                      }
                    >
                      <RestoreIcon />
                    </IconBtn>
                    <IconBtn
                      title="Delete Entire Folder"
                      danger
                      disabled={busy || deletingGroup}
                      onClick={() => setPendingDeleteGroup(g)}
                    >
                      {deletingGroup && pendingDeleteGroup?.id === g.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="size-3.5" strokeWidth={1.75} />
                      )}
                    </IconBtn>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="rounded-xl bg-white shadow-[0_1px_0_rgba(24,24,27,0.04)] ring-1 ring-zinc-200/70">
        {someSelected ? (
          <div className="flex items-center gap-1.5 border-b border-zinc-100 px-3 py-2">
            <span className="mr-1 text-[11px] text-zinc-600">
              {selected.size} selected
            </span>
            <IconBtn
              title="Restore Selected"
              disabled={busy}
              onClick={() => void restoreSelected()}
            >
              <RestoreIcon />
            </IconBtn>
            <IconBtn
              title="Delete Selected"
              danger
              disabled={busy}
              onClick={() => setPendingDeleteIds([...selected])}
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />
            </IconBtn>
            <IconBtn
              title="Clear Selection"
              disabled={busy}
              onClick={() => setSelected(new Set())}
            >
              <ClearIcon />
            </IconBtn>
          </div>
        ) : null}
        <table className="w-full text-left text-xs">
          <thead className="text-zinc-500">
            <tr className="border-b border-zinc-100">
              <th className="w-10 px-3 py-2.5">
                <div className="flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected && !allSelected;
                    }}
                    onChange={toggleAll}
                    aria-label="Select all"
                    className="soft-check"
                  />
                </div>
              </th>
              <th className="px-3 py-2.5 font-medium">Name</th>
              <th className="px-3 py-2.5 font-medium">Folder</th>
              <th className="px-3 py-2.5 font-medium">Archived</th>
              <th className="px-3 py-2.5 font-medium">Created</th>
              <th className="px-3 py-2.5 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr
                key={p.id}
                className="border-b border-zinc-50 last:border-0 hover:bg-zinc-50/60"
              >
                <td className="px-3 py-2.5">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={() => {}}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectOne(p.id, e);
                      }}
                      aria-label={`Select ${p.name}`}
                      className="soft-check"
                    />
                  </div>
                </td>
                <td className="px-3 py-2.5 font-medium text-zinc-900">
                  {p.name}
                </td>
                <td className="px-3 py-2.5 text-zinc-500">
                  {p.group_name || "—"}
                </td>
                <td className="px-3 py-2.5 text-zinc-500">
                  {p.archived_at ? formatDate(p.archived_at) : "—"}
                </td>
                <td className="px-3 py-2.5 text-zinc-500">
                  {formatDate(p.created_at)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="inline-flex items-center gap-0.5">
                    <IconBtn
                      title="Restore"
                      onClick={() => void restoreOne(p.id, router)}
                    >
                      <RestoreIcon />
                    </IconBtn>
                    <IconBtn
                      title="Delete"
                      danger
                      onClick={() => setPendingDeleteIds([p.id])}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.75} />
                    </IconBtn>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <DesignConfirmDialog
          open={Boolean(pendingDeleteIds?.length)}
          title={
            deleteCount === 1
              ? "Delete Project Permanently?"
              : `Delete ${deleteCount} Projects Permanently?`
          }
          message="This cannot be undone. The project, its workspace, and associated Workflows and Exports on this device will be removed."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setPendingDeleteIds(null)}
        />
        <DesignConfirmDialog
          open={Boolean(pendingDeleteGroup)}
          title={
            pendingDeleteGroup
              ? `Delete Folder “${pendingDeleteGroup.name}”?`
              : "Delete Folder?"
          }
          message="This permanently deletes the folder and every project inside it. This cannot be undone."
          confirmLabel={deletingGroup ? "Deleting…" : "Delete Folder"}
          cancelLabel="Cancel"
          danger
          onConfirm={() => void confirmDeleteGroup()}
          onCancel={() => {
            if (!deletingGroup) setPendingDeleteGroup(null);
          }}
        />
      </div>
    </div>
  );
}

async function restoreOne(
  projectId: string,
  router: ReturnType<typeof useRouter>,
) {
  await fetch(`/api/projects/${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived: false }),
  });
  router.refresh();
}

function IconBtn({
  title,
  onClick,
  children,
  danger,
  disabled,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex size-7 items-center justify-center rounded-md disabled:opacity-50 ${
        danger
          ? "text-zinc-400 hover:bg-red-50 hover:text-red-600"
          : "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
      }`}
    >
      {children}
    </button>
  );
}

function ClearIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
    </svg>
  );
}
