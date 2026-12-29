import { NextRequest, NextResponse } from "next/server";

/** Proxy Nominatim so the browser avoids CORS; California-biased. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ detail: "Missing q" }, { status: 400 });
  }
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("viewbox", "-124.5,42.0,-114.0,32.5");
  url.searchParams.set("bounded", "0");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": "SpatialIntelligence/1.0 (local onboarding geocode)",
      Accept: "application/json",
    },
    next: { revalidate: 3600 },
  });
  if (!res.ok) {
    return NextResponse.json({ detail: "Geocode Upstream Failed" }, { status: 502 });
  }
  const rows = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
  if (!rows?.length) {
    return NextResponse.json({ detail: "No Results" }, { status: 404 });
  }
  return NextResponse.json({
    lat: Number(rows[0].lat),
    lng: Number(rows[0].lon),
    label: rows[0].display_name || q,
  });
}
