import { NextRequest } from "next/server";

import { passThroughGet } from "@/lib/auth/pass-through";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  return passThroughGet(request, `/projects/${id}/layers/${layerId}/attributes`);
}
