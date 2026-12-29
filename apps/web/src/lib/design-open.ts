export {
  designWorkspaceHref,
  presentationPresentHref,
} from "@/lib/exports-library-nav";

export const DESIGN_PREVIEW_KINDS = [
  "docs",
  "frame",
  "presentation",
  "storymap",
  "editor",
] as const;

export type DesignPreviewKind = (typeof DESIGN_PREVIEW_KINDS)[number];

export function isDesignPreviewKind(kind: string): kind is DesignPreviewKind {
  return (DESIGN_PREVIEW_KINDS as readonly string[]).includes(kind);
}
