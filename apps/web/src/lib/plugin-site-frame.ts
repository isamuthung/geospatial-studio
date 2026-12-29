/** Where the results viewer loads a hosted site.

MapLibre's worker checks that a message's origin equals the worker's
`location.origin`. A sandbox without allow-same-origin gives the document a URL
origin and the blob worker an opaque origin (`null`), so every tile message is
dropped and the map stays blank. allow-same-origin on the app host would let the
site call the app with the session cookie. The frame therefore uses a host that
does not receive that cookie, and only then allows same-origin.
*/

/** Print uses window.print(); CSV and PDF use a download. Print preview may open a popup. */
const FRAME_CAPABILITIES = "allow-modals allow-downloads allow-popups";

export type ResultsFrame = {
  src: string;
  sandbox:
    | `allow-scripts ${typeof FRAME_CAPABILITIES}`
    | `allow-scripts allow-same-origin ${typeof FRAME_CAPABILITIES}`;
};

function loopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/** Origin for the framed site, or null when the only candidate is the app host. */
export function isolatedSiteOrigin(apiUrl: string, pageOrigin: string): string | null {
  let api: URL;
  let page: URL;
  try {
    api = new URL(apiUrl);
    page = new URL(pageOrigin);
  } catch {
    return null;
  }
  if (loopbackHost(api.hostname)) {
    api.hostname = "results.localhost";
    return api.origin;
  }
  if (api.hostname === page.hostname) return null;
  return api.origin;
}

export function resultsFrame(input: {
  apiUrl: string;
  pageOrigin: string;
  runId: string;
  token: string;
}): ResultsFrame {
  const path = `/plugin-results/${input.runId}/s/${input.token}/index.html`;
  const origin = isolatedSiteOrigin(input.apiUrl, input.pageOrigin);
  if (!origin) return { src: path, sandbox: `allow-scripts ${FRAME_CAPABILITIES}` };
  return {
    src: `${origin}${path}`,
    sandbox: `allow-scripts allow-same-origin ${FRAME_CAPABILITIES}`,
  };
}
