import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/exports/files/${id}/download`);
  return new Response(res.body, {
    status: res.status,
    headers: {
      "Content-Type":
        res.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition":
        res.headers.get("content-disposition") || "attachment",
      ...(res.headers.get("etag")
        ? { ETag: res.headers.get("etag") as string }
        : {}),
    },
  });
}
