import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string; presetId: string }> };

export async function DELETE(_request: Request, context: Ctx) {
  const { id, pluginId, presetId } = await context.params;
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/presets/${presetId}`, { method: "DELETE" });
}
