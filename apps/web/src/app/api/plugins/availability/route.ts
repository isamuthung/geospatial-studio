import { NextResponse } from "next/server";

import { apiFetch } from "@/lib/auth/api";
import { pluginsEnabledFromAvailability } from "@/lib/plugins-enabled";

/** The browser asks the API. A failure stays hidden so a down API does not offer plug-ins. */
export async function GET() {
  try {
    const res = await apiFetch("/plugins/availability");
    const body = res.ok ? await res.json() : null;
    return NextResponse.json({ enabled: pluginsEnabledFromAvailability(body) });
  } catch {
    return NextResponse.json({ enabled: false });
  }
}
