"use client";

import { ChevronLeft, ChevronRight, Hexagon, Layers, Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentType } from "react";

import { ONBOARDING_DIMENSIONS } from "@/components/onboarding/dimensions";
import {
  CATALOG_GEOMETRY_FILTERS,
  CATALOG_LIST_PAGE_SIZE,
  CATALOG_SORT_OPTIONS,
  catalogListFiltersActive,
  catalogListPageCount,
  type CatalogListFilters,
  type CatalogSortId,
} from "@/lib/catalog-intelligence";

type Option = { id: string; label: string };

type Props = {
  filters: CatalogListFilters;
  sort: CatalogSortId;
  totalCount: number;
  filteredCount: number;
  loading?: boolean;
  filteredHint?: string;
  onChange: (next: CatalogListFilters) => void;
  onSortChange: (sort: CatalogSortId) => void;
  onClear: () => void;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  searchPlaceholder?: string;
  /** Energy / Land / … . Public + Admin only — Private and Group group by folders. */
  showDimensionFilter?: boolean;
  /** Admin Published / Unpublished. Options are the two states, not a title. */
  statusValue?: string;
  statusOptions?: Option[];
  onStatusChange?: (id: string) => void;
};

/**
 * Shared Catalog list chrome. Search and one-word menus sit on one row.
 * Folders are rendered by the parent, under this row.
 */
export function CatalogListToolbar({
  filters,
  sort,
  filteredCount,
  loading = false,
  filteredHint,
  onChange,
  onSortChange,
  onClear,
  page = 0,
  pageSize = CATALOG_LIST_PAGE_SIZE,
  onPageChange,
  searchPlaceholder = "Search Catalog",
  showDimensionFilter = true,
  statusValue,
  statusOptions,
  onStatusChange,
}: Props) {
  const active = catalogListFiltersActive(filters, {
    includeDimension: showDimensionFilter,
  });
  const pageCount = catalogListPageCount(filteredCount, pageSize);
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const showPager = Boolean(onPageChange) && !loading && filteredCount > pageSize;
  const dimension = filters.dimension || "all";
  const geometry = filters.geometry || "all";
  const geometryLabel =
    CATALOG_GEOMETRY_FILTERS.find((item) => item.id === geometry)?.label || "All";
  const dimensionLabel =
    dimension === "all"
      ? "All"
      : ONBOARDING_DIMENSIONS.find((item) => item.id === dimension)?.label || "All";
  const sortLabel =
    CATALOG_SORT_OPTIONS.find((item) => item.id === sort)?.label || "Updated";

  function changeFilters(next: CatalogListFilters) {
    onChange(next);
    onPageChange?.(0);
  }

  return (
    <div className="mb-2 flex w-full flex-wrap items-center gap-1.5">
      <div className="relative min-w-52 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
        <input
          type="search"
          value={filters.query}
          onChange={(e) => changeFilters({ ...filters, query: e.target.value })}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          title={filteredHint || undefined}
          className="h-7 w-full rounded-md border border-zinc-200 bg-white py-1 pr-2 pl-7 text-[11px] text-zinc-800 placeholder:text-zinc-400"
        />
      </div>

      {statusOptions && statusValue && onStatusChange ? (
        <TightMenu
          label="Status"
          face={
            statusOptions.find((item) => item.id === statusValue)?.label ||
            statusValue
          }
          value={statusValue}
          options={statusOptions}
          onChange={onStatusChange}
        />
      ) : null}

      {showDimensionFilter ? (
        <TightMenu
          label="Dimension"
          icon={Layers}
          face={dimensionLabel}
          value={dimension}
          options={[
            { id: "all", label: "All" },
            ...ONBOARDING_DIMENSIONS.map((item) => ({
              id: item.id,
              label: item.label,
            })),
          ]}
          onChange={(id) => changeFilters({ ...filters, dimension: id })}
        />
      ) : null}

      <TightMenu
        label="Type"
        icon={Hexagon}
        face={geometry === "all" ? "Type" : geometryLabel}
        value={geometry}
        options={CATALOG_GEOMETRY_FILTERS.map((item) => ({
          id: item.id,
          label: item.label,
        }))}
        onChange={(id) => changeFilters({ ...filters, geometry: id })}
      />

      <TightMenu
        label="Sort"
        face={sort === "updated" ? "Sort" : sortLabel}
        value={sort}
        options={CATALOG_SORT_OPTIONS.map((item) => ({
          id: item.id,
          label: item.label,
        }))}
        onChange={(id) => {
          onSortChange(id as CatalogSortId);
          onPageChange?.(0);
        }}
      />

      {active ? (
        <button
          type="button"
          onClick={() => {
            onClear();
            onPageChange?.(0);
          }}
          className="rounded-md px-1.5 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        >
          Clear
        </button>
      ) : null}

      {showPager && onPageChange ? (
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={safePage <= 0}
            onClick={() => onPageChange(safePage - 1)}
            className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:pointer-events-none disabled:opacity-30"
            aria-label="Previous page"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <span className="min-w-[2.25rem] text-center text-[10px] tabular-nums text-zinc-400">
            {safePage + 1}/{pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount - 1}
            onClick={() => onPageChange(safePage + 1)}
            className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:pointer-events-none disabled:opacity-30"
            aria-label="Next page"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function TightMenu({
  label,
  face,
  value,
  options,
  onChange,
  icon: Icon,
}: {
  label: string;
  face: string;
  value: string;
  options: Option[];
  onChange: (id: string) => void;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] text-zinc-700 hover:bg-zinc-50"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        {Icon ? <Icon className="size-3.5 shrink-0 text-zinc-400" aria-hidden /> : null}
        <span className="whitespace-nowrap">{face}</span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-40 mt-1 min-w-full rounded-md border border-zinc-200 bg-white py-1 shadow-lg"
        >
          {options.map((option) => {
            const picked = option.id === value;
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={picked}
                className={`block w-full whitespace-nowrap px-2 py-1 text-left text-[11px] hover:bg-zinc-50 ${
                  picked ? "font-medium text-zinc-900" : "text-zinc-600"
                }`}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
