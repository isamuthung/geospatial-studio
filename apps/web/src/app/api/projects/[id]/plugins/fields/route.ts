import { proxyPlugin } from "@/lib/server-plugin-proxy";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Ctx) {
  const { id } = await context.params;
  const query = new URL(request.url).search;
  return proxyPlugin(`/projects/${id}/plugins/fields${query}`);
}
