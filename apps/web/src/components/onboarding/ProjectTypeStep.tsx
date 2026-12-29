"use client";

import { Check, ChevronDown, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ContinueButton } from "@/components/onboarding/OnboardingChrome";
import type { ProjectGroup } from "@/lib/projects";

type Props = {
  name: string;
  groupId: string | null;
  groupName: string;
  onNameChange: (name: string) => void;
  onGroupIdChange: (id: string | null) => void;
  onGroupNameChange: (name: string) => void;
  onContinue: () => void;
};

export function ProjectTypeStep({
  name,
  groupId,
  groupName,
  onNameChange,
  onGroupIdChange,
  onGroupNameChange,
  onContinue,
}: Props) {
  const [groups, setGroups] = useState<ProjectGroup[]>([]);
  const [creatingNew, setCreatingNew] = useState(false);
  const [savingFolder, setSavingFolder] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const groupControlRef = useRef<HTMLDivElement>(null);
  const groupNameInputRef = useRef<HTMLInputElement>(null);
  const canContinue = name.trim().length > 0;

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/projects/groups?archived=false");
      if (!res.ok) return;
      const data = (await res.json()) as ProjectGroup[];
      setGroups((current) => {
        const byId = new Map(data.map((group) => [group.id, group]));
        for (const group of current) {
          if (!byId.has(group.id)) byId.set(group.id, group);
        }
        return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
      });
    })();
  }, []);

  useEffect(() => {
    if (creatingNew) {
      window.setTimeout(() => groupNameInputRef.current?.focus(), 0);
    }
  }, [creatingNew]);

  useEffect(() => {
    if (!groupMenuOpen) return;
    function closeMenu(event: PointerEvent) {
      if (!groupControlRef.current?.contains(event.target as Node)) {
        setGroupMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeMenu);
    return () => document.removeEventListener("pointerdown", closeMenu);
  }, [groupMenuOpen]);

  const selectedGroup = groups.find((group) => group.id === groupId) || null;
  const groupLabel = selectedGroup?.name || groupName.trim() || "Folder";

  async function commitNewFolder() {
    const nextName = groupName.trim();
    if (!nextName || savingFolder) return;
    const existing = groups.find(
      (group) => group.name.toLowerCase() === nextName.toLowerCase(),
    );
    if (existing) {
      onGroupIdChange(existing.id);
      onGroupNameChange("");
      setCreatingNew(false);
      setFolderError(null);
      return;
    }
    setSavingFolder(true);
    setFolderError(null);
    try {
      const res = await fetch("/api/projects/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nextName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFolderError(
          typeof data.detail === "string" ? data.detail : "Could not create folder",
        );
        return;
      }
      const created = data as ProjectGroup;
      setGroups((prev) =>
        [...prev.filter((group) => group.id !== created.id), created].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
      onGroupIdChange(created.id);
      onGroupNameChange("");
      setCreatingNew(false);
    } catch {
      setFolderError("Could not create folder");
    } finally {
      setSavingFolder(false);
    }
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[38rem] flex-1 flex-col items-center justify-start overflow-visible px-5 pb-4 pt-10 sm:pt-14">
      <h1 className="text-center text-lg font-semibold tracking-tight text-zinc-950">
        Create a Project
      </h1>

      <label className="mt-8 w-full text-left text-[11px] font-medium text-zinc-600">
        Project Name
        <input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canContinue) {
              e.preventDefault();
              onContinue();
            }
          }}
          aria-label="Project name"
          className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100"
          autoFocus
        />
      </label>

      <div className="mt-4 flex w-full items-end gap-3">
        <div ref={groupControlRef} className="relative min-w-0">
          <p className="mb-1.5 text-left text-[11px] font-medium text-zinc-600">
            Project Folder
            <span className="ml-1 font-normal text-zinc-400">(optional)</span>
          </p>

          {creatingNew ? (
            <div className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-zinc-200/80 px-2.5">
              <input
                ref={groupNameInputRef}
                value={groupName}
                onChange={(event) => onGroupNameChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && groupName.trim()) {
                    event.preventDefault();
                    event.stopPropagation();
                    void commitNewFolder();
                  } else if (event.key === "Escape") {
                    event.stopPropagation();
                    onGroupNameChange("");
                    setFolderError(null);
                    setCreatingNew(false);
                  }
                }}
                aria-label="New folder name"
                placeholder="Folder name"
                className="min-w-0 w-28 bg-transparent px-0.5 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400"
              />
              <button
                type="button"
                disabled={!groupName.trim() || savingFolder}
                onClick={() => void commitNewFolder()}
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-violet-700 hover:bg-white/80 disabled:opacity-35"
                title="Use folder"
              >
                <Check className="size-3.5" strokeWidth={2.25} />
              </button>
              <button
                type="button"
                onClick={() => {
                  onGroupNameChange("");
                  setFolderError(null);
                  setCreatingNew(false);
                }}
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-white/80 hover:text-zinc-700"
                title="Cancel"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setGroupMenuOpen((open) => !open)}
              aria-expanded={groupMenuOpen}
              className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full bg-zinc-200/70 px-3 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-200 hover:text-zinc-900"
            >
              <Plus className="size-3.5 shrink-0" strokeWidth={2} />
              <span className="truncate">{groupLabel}</span>
              <ChevronDown className="size-3 shrink-0 text-zinc-400" />
            </button>
          )}

          {groupMenuOpen && !creatingNew ? (
            <div className="no-scrollbar absolute left-0 top-full z-30 mt-1 max-h-64 w-56 overflow-y-auto rounded-lg bg-white py-1 text-[11px] shadow-xl ring-1 ring-zinc-200/80">
              <p className="px-3 py-1.5 text-[10px] font-medium tracking-wide text-zinc-400">
                Project Folder
              </p>
              <button
                type="button"
                onClick={() => {
                  onGroupIdChange(null);
                  onGroupNameChange("");
                  setGroupMenuOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
              >
                No Folder
                {!groupId && !groupName.trim() ? (
                  <Check className="size-3 text-violet-600" />
                ) : null}
              </button>
              {groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => {
                    onGroupIdChange(group.id);
                    onGroupNameChange("");
                    setGroupMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                >
                  <span className="truncate">{group.name}</span>
                  {groupId === group.id ? (
                    <Check className="size-3 shrink-0 text-violet-600" />
                  ) : null}
                </button>
              ))}
              <div className="my-1 h-px bg-zinc-100" />
              <button
                type="button"
                onClick={() => {
                  onGroupIdChange(null);
                  onGroupNameChange("");
                  setFolderError(null);
                  setGroupMenuOpen(false);
                  setCreatingNew(true);
                }}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
              >
                <Plus className="size-3" strokeWidth={2} />
                New Folder…
              </button>
            </div>
          ) : null}
          {folderError ? (
            <p className="mt-1 max-w-56 text-[11px] text-red-600" role="alert">
              {folderError}
            </p>
          ) : null}
        </div>

        <ContinueButton
          disabled={!canContinue}
          onClick={onContinue}
          className="ml-auto h-10 shrink-0"
        />
      </div>
    </div>
  );
}
