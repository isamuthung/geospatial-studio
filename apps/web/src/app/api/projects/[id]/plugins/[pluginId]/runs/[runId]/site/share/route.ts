import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string; runId: string }> };

export async function POST(request: Request, context: Ctx) {
  const { id, pluginId, runId } = await context.params;
  const body = await request.text();
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/runs/${runId}/site/share`, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json" },
  });
}
