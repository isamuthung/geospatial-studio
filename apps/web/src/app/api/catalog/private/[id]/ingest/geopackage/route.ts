import { NextRequest } from "next/server";

import { proxyCatalogIngestUpload } from "@/lib/catalog-ingest-proxy";

/** Literal so Next can static-analyze the route segment config. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return proxyCatalogIngestUpload(
    request,
    `/catalog/private/${id}/ingest/geopackage`,
  );
}
