import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string; runId: string }> };

export async function POST(_request: Request, context: Ctx) {
  const { id, pluginId, runId } = await context.params;
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/runs/${runId}/cancel`, { method: "POST" });
}
