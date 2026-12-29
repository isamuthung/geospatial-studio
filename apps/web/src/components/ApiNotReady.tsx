export function ApiNotReady() {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-2 bg-[#fafbfc] px-6 text-center">
      <h1 className="text-sm font-semibold text-zinc-900">
        The Data Service Is Not Running
      </h1>
      <p className="max-w-sm text-xs leading-relaxed text-zinc-500">
        It may still be starting. Reload in a moment. If this stays, run
        &ldquo;docker compose logs api&rdquo; to see why.
      </p>
      {/* A full reload, so the page is rendered again on the server. */}
      <a
        href=""
        className="mt-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
      >
        Reload
      </a>
    </div>
  );
}
