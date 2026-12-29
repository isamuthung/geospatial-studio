/**
 * Cascade delete for Research AI chat folders (Sources + Citations).
 */

import type { WorkspaceSnapshot, WorkspaceTab } from "@/lib/workspace-board";
import {
  collectDescendantFolderIds,
  deleteLibraryFolders,
} from "@/lib/library-folders";
import {
  deleteResearchAiChat,
  emptyResearchAiSession,
  type ResearchAiChat,
  type ResearchAiSession,
} from "@/lib/research-ai";

export type ResearchChatFolderLink = {
  title: string;
  chatFolderId: string | null;
};

export function researchChatFolderLinks(
  snapshot: Pick<WorkspaceSnapshot, "tabs">,
): ResearchChatFolderLink[] {
  const out: ResearchChatFolderLink[] = [];
  for (const t of snapshot.tabs || []) {
    if (t.type !== "research-ai" || !t.researchAi) continue;
    for (const c of t.researchAi.chats || []) {
      out.push({ title: c.title, chatFolderId: c.chatFolderId });
    }
  }
  return out;
}

export function researchChatsUsingFolders(
  session: ResearchAiSession | null | undefined,
  folderIds: Set<string>,
): ResearchAiChat[] {
  return (session?.chats || []).filter(
    (c) => c.chatFolderId && folderIds.has(c.chatFolderId),
  );
}

export function linkedResearchChatTitles(
  snapshot: Pick<WorkspaceSnapshot, "tabs" | "libraryFolders">,
  folderId: string,
): string[] {
  const remove = collectDescendantFolderIds(
    snapshot.libraryFolders || [],
    folderId,
  );
  const titles: string[] = [];
  for (const t of snapshot.tabs || []) {
    if (t.type !== "research-ai" || !t.researchAi) continue;
    for (const c of researchChatsUsingFolders(t.researchAi, remove)) {
      titles.push((c.title || "Untitled chat").trim() || "Untitled chat");
    }
  }
  return titles;
}

function dropFoldersAndChatsFromSession(
  session: ResearchAiSession,
  folderIds: Set<string>,
  chatIds: Set<string>,
): ResearchAiSession {
  let chats = session.chats.filter((c) => !chatIds.has(c.id));
  chats = chats.map((c) => {
    let next = c;
    if (next.chatFolderId && folderIds.has(next.chatFolderId)) {
      next = { ...next, chatFolderId: null };
    }
    if (next.scope?.kind === "folders") {
      const ids = next.scope.folderIds.filter((id) => !folderIds.has(id));
      next = {
        ...next,
        scope: ids.length ? { kind: "folders", folderIds: ids } : null,
      };
    }
    return next;
  });
  if (!chats.length) return emptyResearchAiSession();
  const activeChatId =
    session.activeChatId && chats.some((c) => c.id === session.activeChatId)
      ? session.activeChatId
      : chats[chats.length - 1]!.id;
  return { activeChatId, chats };
}

function pruneCitationMembership(
  s: WorkspaceSnapshot,
  keepIds: Set<string>,
): WorkspaceSnapshot {
  const patchTab = (t: WorkspaceTab): WorkspaceTab => {
    if (!t.design) return t;
    const worksCitedIds = (t.design.worksCitedIds || []).filter((id) =>
      keepIds.has(id),
    );
    const prevLegacy = Array.isArray(t.design.citations)
      ? t.design.citations
      : null;
    const nextLegacy = prevLegacy
      ? prevLegacy.filter((c) => keepIds.has(c.id))
      : null;
    const worksSame =
      worksCitedIds.length === (t.design.worksCitedIds || []).length;
    const legacySame =
      !prevLegacy || nextLegacy!.length === prevLegacy.length;
    if (worksSame && legacySame) return t;
    return {
      ...t,
      design: {
        ...t.design,
        worksCitedIds,
        ...(nextLegacy ? { citations: nextLegacy } : {}),
      },
    };
  };
  return {
    ...s,
    tabs: s.tabs.map(patchTab),
    libraryTabs: (s.libraryTabs || []).map(patchTab),
  };
}

/** Delete a Sources folder tree, its Bundles, filed citations, and linked chats. */
export function purgeFolderTreeFromSnapshot(
  s: WorkspaceSnapshot,
  folderId: string,
): WorkspaceSnapshot {
  const folders = s.libraryFolders || [];
  if (!folders.some((f) => f.id === folderId)) return s;
  const remove = collectDescendantFolderIds(folders, folderId);
  const { folders: nextFolders, library } = deleteLibraryFolders(
    folders,
    s.docsAiLibrary || [],
    folderId,
    { purgeBundles: true },
  );
  const linkedIds = new Set<string>();
  for (const t of s.tabs) {
    if (t.type !== "research-ai" || !t.researchAi) continue;
    for (const c of researchChatsUsingFolders(t.researchAi, remove)) {
      linkedIds.add(c.id);
    }
  }
  const citationsLibrary = (s.citationsLibrary || []).filter(
    (c) => !c.folderId || !remove.has(c.folderId),
  );
  const next: WorkspaceSnapshot = {
    ...s,
    libraryFolders: nextFolders,
    docsAiLibrary: library,
    citationsLibrary,
    tabs: s.tabs.map((t) => {
      if (t.type !== "research-ai" || !t.researchAi) return t;
      return {
        ...t,
        researchAi: dropFoldersAndChatsFromSession(
          t.researchAi,
          remove,
          linkedIds,
        ),
      };
    }),
  };
  return pruneCitationMembership(
    next,
    new Set(citationsLibrary.map((c) => c.id)),
  );
}

/** Delete a Research AI chat and the Sources folder it owns. */
export function purgeResearchAiChatFromSnapshot(
  s: WorkspaceSnapshot,
  chatId: string,
): WorkspaceSnapshot {
  let folderId: string | null = null;
  for (const t of s.tabs) {
    if (t.type !== "research-ai" || !t.researchAi) continue;
    const chat = t.researchAi.chats.find((c) => c.id === chatId);
    if (chat?.chatFolderId) {
      folderId = chat.chatFolderId;
      break;
    }
  }
  if (folderId) return purgeFolderTreeFromSnapshot(s, folderId);
  return {
    ...s,
    tabs: s.tabs.map((t) => {
      if (t.type !== "research-ai" || !t.researchAi) return t;
      if (!t.researchAi.chats.some((c) => c.id === chatId)) return t;
      return {
        ...t,
        researchAi: deleteResearchAiChat(t.researchAi, chatId),
      };
    }),
  };
}
