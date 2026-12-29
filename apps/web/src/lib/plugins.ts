export type PluginConnectionStatus =
  | "not_connected"
  | "connected"
  | "unreachable"
  | "auth_failed"
  | "incompatible";

export type PluginFieldRole = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  suggest: string[];
  categories: string[] | null;
};

export type PluginSlot = {
  key: string;
  label: string;
  /** Shorter row label when the manifest provides short_label. */
  shortLabel?: string | null;
  description: string;
  kind: string;
  geometry: string | null;
  required: boolean;
  multiple: boolean;
  isTarget: boolean;
  contextRadiusM: number | null;
  fieldRoles: PluginFieldRole[];
  profiles?: PluginProfile[];
  reservedPrefixes?: string[];
};

export type PluginProfile = {
  id: string;
  label: string;
  shortLabel?: string | null;
  help?: string | null;
  accepts: string[];
  fallbackFor: string[];
  fieldRoles: PluginFieldRole[];
  parameters: PluginParameter[];
  contextRadiusM?: number | null;
  defaultPrefix?: string | null;
};

export type PluginParameter = {
  key: string;
  label: string;
  type: string;
  default: unknown;
  options: unknown[] | null;
  help: string | null;
  min: number | null;
  max: number | null;
  /** Slot key, or another section name. Empty means the general parameters section. */
  group: string | null;
  /** Slot key. The control is hidden when that slot has no layer. */
  dependsOn: string | null;
  /** Shorter row label when the manifest provides short_label. */
  shortLabel?: string | null;
  /** Hide the control, and omit it from the job, while any condition is false. */
  visibleWhen?: Array<{ param: string; equals?: unknown; in?: unknown[]; includes?: unknown }>;
};

export type PluginIcon = {
  svg: string | null;
  pngBase64: string | null;
  accent: string | null;
};

export type PluginUiContent = {
  slots?: "required" | "optional" | string[];
  parameters?: string[];
  groups?: string[];
  section?: string;
  content?: PluginUiContent[];
  /** Place the recipe and saved-preset picker here. At most one tab uses this. */
  presets?: boolean;
};

export type PluginUi = {
  tabs: Array<{
    id: string;
    label: string;
    description?: string | null;
    columns?: number | null;
    content?: PluginUiContent[];
  }>;
  presets: Array<{
    id: string;
    label: string;
    description?: string | null;
    parameters?: Record<string, unknown>;
  }>;
  widgets: Record<string, string>;
};

export type PluginOutput = {
  key: string;
  kind: string;
  geometry: string | null;
  description: string;
  label?: string | null;
  units?: string | null;
};

export type PluginCatalogItem = {
  id: string;
  slug: string;
  name: string;
  description: string;
  defaultBaseUrl: string;
  baseUrl: string | null;
  status: PluginConnectionStatus;
  statusMessage: string | null;
  pluginVersion: string | null;
  contractVersion: string | null;
  /** True when this viewer may hide the catalog row (the adder, or a product admin). */
  removable?: boolean;
  manifestFetchedAt?: string | null;
  pastRunCount?: number;
  pastProjectCount?: number;
  model: {
    version: string;
    trainedOn: string | null;
    validationSummary: string | null;
  } | null;
  manifest: {
    inputs: PluginSlot[];
    parameters: PluginParameter[];
    outputs: PluginOutput[];
    icon?: PluginIcon | null;
    ui?: PluginUi | null;
  } | null;
};

export function pluginStatusLabel(status: PluginConnectionStatus): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "unreachable":
      return "Unreachable";
    case "auth_failed":
      return "Auth Failed";
    case "incompatible":
      return "Incompatible";
    default:
      return "Not Connected";
  }
}

async function readPlugin(res: Response): Promise<PluginCatalogItem> {
  const data = (await res.json().catch(() => null)) as PluginCatalogItem | { detail?: string } | null;
  if (!res.ok || !data || !("id" in data)) {
    const detail = data && "detail" in data ? data.detail : null;
    throw new Error(typeof detail === "string" ? detail : "Could not update the plug-in");
  }
  return data;
}

export async function addPlugin(baseUrl: string, secret: string): Promise<PluginCatalogItem> {
  const res = await fetch("/api/plugins", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baseUrl, secret }),
  });
  return readPlugin(res);
}

export async function fetchPluginCatalog(): Promise<PluginCatalogItem[]> {
  const res = await fetch("/api/plugins");
  const data = (await res.json().catch(() => null)) as PluginCatalogItem[] | { detail?: string } | null;
  if (!res.ok || !Array.isArray(data)) {
    const detail = data && !Array.isArray(data) ? data.detail : null;
    throw new Error(typeof detail === "string" ? detail : "Could not load plug-ins");
  }
  return data;
}

export async function testPluginConnection(
  pluginId: string,
  baseUrl: string,
  secret: string,
): Promise<PluginCatalogItem> {
  const res = await fetch(`/api/plugins/${pluginId}/connection`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baseUrl, secret }),
  });
  return readPlugin(res);
}

export async function refreshPluginManifest(pluginId: string): Promise<PluginCatalogItem> {
  const res = await fetch(`/api/plugins/${pluginId}/refresh`, { method: "POST" });
  return readPlugin(res);
}

export async function disconnectPlugin(pluginId: string): Promise<PluginCatalogItem> {
  const res = await fetch(`/api/plugins/${pluginId}/connection`, { method: "DELETE" });
  return readPlugin(res);
}

export async function removePlugin(pluginId: string): Promise<void> {
  const res = await fetch(`/api/plugins/${pluginId}`, { method: "DELETE" });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(typeof data?.detail === "string" ? data.detail : "Could not remove the plug-in");
  }
}
