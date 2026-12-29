"use client";

import { CatalogLayerBrowser } from "@/components/catalog/CatalogLayerBrowser";
import type { CatalogSource } from "@/lib/catalog-types";

type Props = {
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  sourcesById: Map<string, CatalogSource>;
};

/** Onboarding layer step — pick loaded catalog layers. Sources are added in Catalog. */
export function DataSelectionStep({ selectedIds, onToggle, sourcesById }: Props) {
  return (
    <CatalogLayerBrowser
      selectedIds={selectedIds}
      onToggle={onToggle}
      sourcesById={sourcesById}
      layersCap={null}
      variant="page"
      requireReady
      clickAdds
    />
  );
}
