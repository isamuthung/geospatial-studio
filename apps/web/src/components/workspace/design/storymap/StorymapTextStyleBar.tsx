"use client";

import { StyleToolbar } from "@/components/workspace/design/StyleToolbar";
import type {
  DesignFontId,
  DesignTextBlock,
  DesignTextRole,
} from "@/lib/design-document";
import {
  STORYMAP_DEFAULT_BODY_PT,
  STORYMAP_DEFAULT_HEADING_PT,
  storymapInlineRolePreset,
  type StorymapTextStyle,
} from "@/lib/storymap-document";

export type StorymapTextStylePatch = Partial<StorymapTextStyle> & {
  /** From StyleToolbar — maps to textDecoration. */
  underline?: boolean;
};

type Props = {
  style: StorymapTextStyle | null | undefined;
  /** Overrides shown in the ribbon while a range is selected. */
  selectionStyle?: StorymapTextStyle | null;
  /** Theme / computed body font when the run has no explicit family. */
  fallbackFontFamily?: DesignFontId;
  /** Style → Type paragraph size (ribbon Paragraph preset). */
  typeBodySize?: number;
  /** Style → Type header size (ribbon Header preset). */
  typeHeadingSize?: number;
  onChange: (patch: StorymapTextStylePatch) => void;
  /** Open Ctrl+K link editor for the current selection. */
  onRequestLink?: () => void;
  /** Connect the highlighted in-text citation, or insert a mark at the caret. */
  onRequestCite?: () => void;
};

const STORYMAP_STYLES: { role: DesignTextRole; label: string }[] = [
  { role: "heading", label: "Header" },
  { role: "subheading", label: "Subheader" },
  { role: "paragraph", label: "Paragraph" },
];

/**
 * Storymap text uses the same formatting surface as Docs. The adapter keeps
 * Storymap's compact style object while sharing Docs controls and icons.
 */
export function StorymapTextStyleBar({
  style,
  selectionStyle,
  fallbackFontFamily,
  typeBodySize = STORYMAP_DEFAULT_BODY_PT,
  typeHeadingSize = STORYMAP_DEFAULT_HEADING_PT,
  onChange,
  onRequestLink,
  onRequestCite,
}: Props) {
  const s = { ...(style || {}), ...(selectionStyle || {}) };
  const role: DesignTextRole =
    s.role === "heading" || s.role === "subheading" || s.role === "paragraph"
      ? s.role
      : "paragraph";
  const headingRole = role === "heading" || role === "subheading";

  const block: DesignTextBlock = {
    id: "storymap-text-style",
    type: "text",
    role,
    content: "",
    frame: { x: 0, y: 0, width: 0, height: 0 },
    fontFamily: s.fontFamily || fallbackFontFamily,
    fontSize: s.fontSize ?? (headingRole ? typeHeadingSize : typeBodySize),
    fontWeight: Number(s.fontWeight) || 400,
    fontStyle: s.fontStyle || "normal",
    underline: s.textDecoration === "underline",
    color: s.color,
    highlight: s.highlight,
    align: s.textAlign || "left",
    lineHeight: s.lineHeight ?? 1.5,
    listStyle: s.listStyle || "none",
    listVariant: s.listVariant ?? 0,
    listChecked: s.listChecked ?? false,
  };

  function apply(patch: Partial<DesignTextBlock>) {
    if (
      patch.role === "heading" ||
      patch.role === "subheading" ||
      patch.role === "paragraph"
    ) {
      const preset = storymapInlineRolePreset(
        patch.role,
        typeHeadingSize,
        typeBodySize,
      );
      onChange({
        role: patch.role,
        fontSize: preset.fontSize,
        fontWeight: preset.fontWeight,
        lineHeight: preset.lineHeight,
        fontStyle: "normal",
      });
      return;
    }

    const out: StorymapTextStylePatch = {};
    if (patch.fontFamily !== undefined) out.fontFamily = patch.fontFamily;
    if (patch.fontSize !== undefined) out.fontSize = patch.fontSize;
    if (patch.fontWeight !== undefined) out.fontWeight = patch.fontWeight;
    if (patch.fontStyle !== undefined) out.fontStyle = patch.fontStyle;
    if (patch.underline !== undefined) out.underline = patch.underline;
    if (patch.color !== undefined) out.color = patch.color;
    if (patch.highlight !== undefined) out.highlight = patch.highlight;
    if (patch.align !== undefined) out.textAlign = patch.align;
    if (patch.lineHeight !== undefined) out.lineHeight = patch.lineHeight;
    if (patch.listStyle !== undefined) out.listStyle = patch.listStyle;
    if (patch.listVariant !== undefined) out.listVariant = patch.listVariant;
    if (patch.listChecked !== undefined) out.listChecked = patch.listChecked;
    onChange(out);
  }

  return (
    <div
      data-storymap-text-toolbar
      className="relative z-50 shrink-0 overflow-visible"
    >
      <StyleToolbar
        block={block}
        format="docs"
        docsStyleOptions={STORYMAP_STYLES}
        onChange={apply}
        onRequestLink={onRequestLink}
        onRequestCite={onRequestCite}
      />
    </div>
  );
}
