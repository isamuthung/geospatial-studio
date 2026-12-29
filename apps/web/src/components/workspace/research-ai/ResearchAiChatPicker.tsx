"use client";

import { Trash2 } from "lucide-react";

import {
  isBlankResearchAiChat,
  type ResearchAiChat,
} from "@/lib/research-ai";

type Props = {
  chats: ResearchAiChat[];
  activeChatId: string | null;
  open: boolean;
  onSelect: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
};

/**
 * In-flow chat list above Sources — Manage Chats expands this and pushes
 * Sources down (not a popover).
 */
export function ResearchAiChatPicker({
  chats,
  activeChatId,
  open,
  onSelect,
  onDeleteChat,
}: Props) {
  const active =
    chats.find((c) => c.id === activeChatId) || chats[chats.length - 1];
  const sorted = [...chats].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );

  return (
    <div
      className={`grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="no-scrollbar max-h-48 overflow-y-auto border-t border-zinc-200/80 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {sorted.map((c) => {
            const selected = c.id === active?.id;
            const canDelete =
              chats.length > 1 || !isBlankResearchAiChat(c);
            return (
              <div
                key={c.id}
                className={`flex items-center gap-0.5 px-1 ${
                  selected ? "bg-[var(--accent-soft)]" : "hover:bg-zinc-50"
                }`}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate px-1.5 py-1.5 text-left text-[11px] font-medium text-zinc-800"
                  onClick={() => onSelect(c.id)}
                >
                  {c.title}
                </button>
                {canDelete ? (
                  <button
                    type="button"
                    title="Delete chat"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteChat(c.id);
                    }}
                  >
                    <Trash2 className="size-3" strokeWidth={2} />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
