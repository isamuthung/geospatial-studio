import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string; pluginId: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id, pluginId } = await context.params;
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/presets`);
}

export async function POST(request: Request, context: Ctx) {
  const { id, pluginId } = await context.params;
  const body = await request.text();
  return proxyPlugin(`/projects/${id}/plugins/${pluginId}/presets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}
