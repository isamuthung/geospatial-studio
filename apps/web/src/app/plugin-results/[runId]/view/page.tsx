import { headers } from "next/headers";

import { ResultsFrame } from "@/app/plugin-results/[runId]/view/ResultsFrame";
import { resultsFrame } from "@/lib/plugin-site-frame";

type PageProps = {
  params: Promise<{ runId: string }>;
  searchParams: Promise<{ t?: string }>;
};

export default async function ResultsMapPage({ params, searchParams }: PageProps) {
  const { runId } = await params;
  const { t } = await searchParams;
  const tokenOk = typeof t === "string" && /^[A-Za-z0-9_-]{20,200}$/.test(t);
  const runOk = /^[A-Za-z0-9_-]{1,64}$/.test(runId);
  if (!tokenOk || !runOk) {
    return <main className="p-8 text-sm text-zinc-800">This results link is not valid.</main>;
  }
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  const frame = resultsFrame({
    apiUrl: process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "http://127.0.0.1:8000",
    pageOrigin: `${proto}://${host}`,
    runId,
    token: t,
  });
  return <ResultsFrame src={frame.src} sandbox={frame.sandbox} />;
}
