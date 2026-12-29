"use client";

import type { CSSProperties } from "react";

import { MapFeatureDetailPane } from "@/components/map/MapFeatureDetailPane";
import type { MapFeatureDetailSelection } from "@/lib/map-table-focus";

type Props = {
  open: boolean;
  properties: Record<string, unknown> | null;
  layerTitle?: string;
  displayField?: string | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  visibleFields?: string[] | null;
  /** @deprecated Unused — unified pane pages fields internally. */
  previewLimit?: number;
  onClose: () => void;
  /** @deprecated Dock / open-table actions removed from unified pane. */
  onViewAllAttributes?: () => void;
  /** @deprecated Dock / open-table actions removed from unified pane. */
  onAddTable?: () => void;
  /** Kept for call-site compat; positioning is set by `placement`. */
  style?: CSSProperties;
  placement?: "top-left" | "bottom-right";
  /** When set, this card replaces the default field list. */
  cardTemplate?: unknown;
};

/**
 * Map-click inspect — compact 4-row scroller. X dismisses; click a point again to reopen.
 */
export function FeatureInspectPopup({
  open,
  properties,
  layerTitle,
  displayField,
  fieldAliases,
  useFieldAlias = true,
  visibleFields,
  onClose,
  placement = "top-left",
  cardTemplate = null,
}: Props) {
  if (!open || !properties) return null;

  let props = properties;
  if (cardTemplate == null && visibleFields != null) {
    if (!visibleFields.length) {
      props = {};
    } else {
      const lower = new Map(
        Object.entries(properties).map(([k, v]) => [k.toLowerCase(), [k, v] as const]),
      );
      const next: Record<string, unknown> = {};
      for (const field of visibleFields) {
        const hit =
          (field in properties
            ? ([field, properties[field]] as const)
            : null) || lower.get(field.toLowerCase());
        if (hit) next[hit[0]] = hit[1];
      }
      props = next;
    }
  }

  const selection: MapFeatureDetailSelection = {
    properties: props,
    layerTitle,
    displayField,
  };

  return (
    <MapFeatureDetailPane
      open={open}
      selection={selection}
      fieldAliases={fieldAliases}
      useFieldAlias={useFieldAlias}
      onClose={onClose}
      placement={placement}
      cardTemplate={cardTemplate}
    />
  );
}
