"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { AuthUser } from "@/lib/auth/api";

/** The one setting a single-user install needs: the name on published work. */
export function HomeSettingsDialog({
  user,
  onClose,
}: {
  user: AuthUser;
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(user.display_name?.trim() || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_name: name.trim() }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Could Not Save. Try Again.");
      setSaving(false);
      return;
    }
    router.refresh();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/30"
        onClick={onClose}
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="home-settings-title"
        onSubmit={save}
        className="relative w-full max-w-sm rounded-xl border border-zinc-200 bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
          <h2
            id="home-settings-title"
            className="text-sm font-semibold text-zinc-950"
          >
            Settings
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-50 hover:text-zinc-700"
            onClick={onClose}
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-5 py-4">
          <label className="block text-xs font-medium text-zinc-700">
            Your Name
            <input
              ref={inputRef}
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              className="mt-1.5 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-[13px] text-zinc-900"
            />
          </label>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            Shown as the author on maps and storymaps you publish.
          </p>
          {error ? (
            <p className="mt-2 text-[11px] text-red-600" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-accent">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
