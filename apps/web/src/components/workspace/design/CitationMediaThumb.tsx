"use client";

import { useEffect, useState } from "react";

import type { DesignCitation } from "@/lib/design-document";
import { getProjectUploadBlob } from "@/lib/project-uploads";

type Props = {
  citation: Pick<DesignCitation, "mediaUrl" | "mediaUploadId" | "mediaCaption" | "quote">;
  className?: string;
  imgClassName?: string;
};

/** Renders a media citation face from a remote URL or a local screenshot upload. */
export function CitationMediaThumb({
  citation,
  className,
  imgClassName,
}: Props) {
  const [src, setSrc] = useState<string | null>(
    citation.mediaUploadId ? null : citation.mediaUrl || null,
  );

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    const t = window.setTimeout(() => {
      if (citation.mediaUploadId) {
        void getProjectUploadBlob(citation.mediaUploadId).then((blob) => {
          if (cancelled || !blob) return;
          const url = URL.createObjectURL(blob);
          revoked = url;
          setSrc(url);
        });
        return;
      }
      setSrc(citation.mediaUrl || null);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [citation.mediaUrl, citation.mediaUploadId]);

  if (!src) return null;
  return (
    <div className={className}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={citation.mediaCaption || citation.quote || ""}
        className={imgClassName}
        draggable={false}
      />
    </div>
  );
}
