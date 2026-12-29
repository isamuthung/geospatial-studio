import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string; runId: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id, pluginId, runId } = await context.params;
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/runs/${runId}`);
}

export async function DELETE(request: Request, context: Ctx) {
  const { id, pluginId, runId } = await context.params;
  const body = await request.text();
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/runs/${runId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body,
  });
}
