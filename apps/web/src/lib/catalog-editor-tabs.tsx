import type { LucideIcon } from "lucide-react";
import {
  FileText,
  ScanSearch,
  SlidersHorizontal,
  Table2,
} from "lucide-react";

import type { CatalogEditorTab } from "@/lib/catalog-form";

/** Shared catalog editor / Layer Details tab chrome (admin + home). */
export const CATALOG_EDITOR_TABS: {
  id: CatalogEditorTab;
  label: string;
  Icon: LucideIcon;
}[] = [
  { id: "details", label: "Details", Icon: FileText },
  { id: "fields", label: "Fields", Icon: Table2 },
  { id: "inspect", label: "Inspect", Icon: ScanSearch },
  { id: "advanced", label: "Advanced", Icon: SlidersHorizontal },
];

export const LAYER_DETAILS_TABS = CATALOG_EDITOR_TABS.filter(
  (
    t,
  ): t is (typeof CATALOG_EDITOR_TABS)[number] & {
    id: "details" | "fields";
  } => t.id === "details" || t.id === "fields",
);
