import { NextRequest } from "next/server";

import { proxyCatalogIngestUpload } from "@/lib/catalog-ingest-proxy";

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  return proxyCatalogIngestUpload(request, "/catalog/spatial-file/layers");
}
