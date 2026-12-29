import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string }> };

export async function PUT(request: Request, context: Ctx) {
  const { id, pluginId } = await context.params;
  const body = await request.text();
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/presets/last`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
  });
}
