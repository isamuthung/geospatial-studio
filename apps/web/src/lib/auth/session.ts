import { cache } from "react";

import type { AuthUser } from "@/lib/auth/api";
import { apiFetchAuthed } from "@/lib/auth/server-api";

/** The local user, read once per page. Null only when the API is not running. */
export const getSessionUser = cache(async (): Promise<AuthUser | null> => {
  const res = await apiFetchAuthed("/auth/me");
  return res.ok ? ((await res.json()) as AuthUser) : null;
});
