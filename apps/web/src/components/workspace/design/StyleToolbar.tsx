"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Bold,
  CheckSquare,
  ChevronDown,
  Highlighter,
  ImageIcon,
  Italic,
  List,
  ListOrdered,
  PaintBucket,
  RotateCcw,
  Underline,
  Variable,
  Link as LinkIcon,
  Quote,
} from "lucide-react";

import type {
  DesignFontId,
  DesignFormat,
  DesignTextBlock,
  DesignTextRole,
  DesignViewState,
} from "@/lib/design-document";
import { automationProductLabel } from "@/lib/design-document";
import {
  DESIGN_FONTS,
  DESIGN_FONT_SIZE_PRESETS,
  DESIGN_LINE_SPACINGS,
  DOCS_BULLET_PRESETS,
  DOCS_CHECK_PRESETS,
  DOCS_NUMBER_PRESETS,
  defaultTextStyle,
  docsBulletGlyph,
  docsNumberLabel,
  fontStack,
} from "@/lib/design-style";
import { saveProjectUpload } from "@/lib/project-uploads";

type Props = {
  block: DesignTextBlock;
  format: DesignFormat;
  onChange: (patch: Partial<DesignTextBlock>) => void;
  workflowBound?: boolean;
  onMarkWorkflowVariable?: () => void;
  /** Docs page background controls */
  view?: DesignViewState;
  onChangeView?: (patch: Partial<DesignViewState>) => void;
  docsPageIndex?: number;
  projectId?: string;
  /** Reuse Docs text controls without the paragraph-style preset menu. */
  hideDocsStyleSelect?: boolean;
  /** Override paragraph-style menu (e.g. Storymap: Header / Subheader / Paragraph). */
  docsStyleOptions?: { role: DesignTextRole; label: string }[];
  /** Docs: open Ctrl+K link popover for the current selection. */
  onRequestLink?: () => void;
  /** Storymap: cite the highlighted sentence. */
  onRequestCite?: () => void;
  /** Docs: point size at the caret. Null means the selection mixes sizes. */
  shownFontSize?: number | null;
};

const DOCS_STYLES: { role: DesignTextRole; label: string }[] = [
  { role: "paragraph", label: "Normal text" },
  { role: "title", label: "Title" },
  { role: "heading", label: "Heading" },
  { role: "subheading", label: "Subheading" },
];

export function StyleToolbar({
  block,
  format,
  onChange,
  workflowBound = false,
  onMarkWorkflowVariable,
  view,
  onChangeView,
  docsPageIndex = 1,
  projectId,
  hideDocsStyleSelect = false,
  docsStyleOptions,
  onRequestLink,
  onRequestCite,
  shownFontSize,
}: Props) {
  const allowLists = block.role !== "title";
  const defaultSize = format === "docs" ? 11 : 14;
  const defaultLine = format === "docs" ? 1.15 : 1.3;
  const isDocs = format === "docs";
  const size =
    shownFontSize !== undefined
      ? shownFontSize
      : (block.fontSize ?? defaultSize);
  const fontId =
    (block.fontFamily as DesignFontId | undefined) ||
    (format === "docs" ? "arial" : "sans");
  const styleOptions = docsStyleOptions || DOCS_STYLES;

  function keepEditorFocus(e: MouseEvent | PointerEvent) {
    const t = e.target as HTMLElement;
    // Size / custom inputs need focus. Font menu buttons must not steal the
    // document selection or Storymap/Docs highlight styles never apply.
    if (t.closest("input, select, textarea")) return;
    e.preventDefault();
  }

  function applyDocsStyle(role: DesignTextRole) {
    const style = defaultTextStyle("docs", role);
    onChange({
      role,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      fontWeight: style.fontWeight,
      fontStyle: "normal",
      listStyle: role === "title" ? "none" : block.listStyle,
    });
  }

  return (
    <div
      data-design-chrome
      className="flex min-h-[28px] shrink-0 flex-wrap items-center gap-0.5 px-1.5 py-0.5 text-[10px]"
      onMouseDown={keepEditorFocus}
    >
      {isDocs && !hideDocsStyleSelect ? (
        <DocsStyleSelect
          role={block.role}
          options={styleOptions}
          onPick={applyDocsStyle}
        />
      ) : null}

      <FontFamilySelect
        value={fontId}
        onChange={(id) => onChange({ fontFamily: id })}
      />

      <FontSizeControl
        value={size}
        onChange={(fontSize) => onChange({ fontSize })}
      />

      <Divider />

      <IconToggle
        active={(block.fontWeight ?? 400) >= 600}
        onClick={() =>
          onChange({ fontWeight: (block.fontWeight ?? 400) >= 600 ? 400 : 700 })
        }
        title="Bold"
      >
        <Bold className="size-3" strokeWidth={1.75} />
      </IconToggle>
      <IconToggle
        active={block.fontStyle === "italic"}
        onClick={() =>
          onChange({
            fontStyle: block.fontStyle === "italic" ? "normal" : "italic",
          })
        }
        title="Italic"
      >
        <Italic className="size-3" strokeWidth={1.75} />
      </IconToggle>
      <IconToggle
        active={Boolean(block.underline)}
        onClick={() => onChange({ underline: !block.underline })}
        title="Underline"
      >
        <Underline className="size-3" strokeWidth={1.75} />
      </IconToggle>
      {isDocs && onRequestLink ? (
        <IconToggle
          active={false}
          onClick={() => onRequestLink()}
          title="Insert link (Ctrl+K)"
        >
          <LinkIcon className="size-3" strokeWidth={1.75} />
        </IconToggle>
      ) : null}
      {isDocs && onRequestCite ? (
        <IconToggle
          active={false}
          onClick={() => onRequestCite()}
          title="Cite highlighted sentence"
        >
          <Quote className="size-3" strokeWidth={1.75} />
        </IconToggle>
      ) : null}

      <ColorIconButton
        title="Text color"
        value={block.color || "#18181b"}
        underline
        onChange={(color) => onChange({ color })}
      />
      <ColorIconButton
        title="Highlight color"
        value={block.highlight || "#ffffff"}
        icon="highlight"
        allowClear
        onChange={(highlight) => onChange({ highlight })}
        onClear={() => onChange({ highlight: null })}
      />

      <Divider />

      <IconToggle
        active={(block.align ?? "left") === "left"}
        onClick={() => onChange({ align: "left" })}
        title="Align Left"
      >
        <AlignLeft className="size-3" strokeWidth={1.75} />
      </IconToggle>
      <IconToggle
        active={block.align === "center"}
        onClick={() => onChange({ align: "center" })}
        title="Align Center"
      >
        <AlignCenter className="size-3" strokeWidth={1.75} />
      </IconToggle>
      <IconToggle
        active={block.align === "right"}
        onClick={() => onChange({ align: "right" })}
        title="Align Right"
      >
        <AlignRight className="size-3" strokeWidth={1.75} />
      </IconToggle>

      {!isDocs ? (
        <>
          <Divider />
          <IconToggle
            active={(block.verticalAlign ?? "top") === "top"}
            onClick={() => onChange({ verticalAlign: "top" })}
            title="Align Top"
          >
            <AlignVerticalJustifyStart className="size-3" strokeWidth={1.75} />
          </IconToggle>
          <IconToggle
            active={block.verticalAlign === "middle"}
            onClick={() => onChange({ verticalAlign: "middle" })}
            title="Align Middle"
          >
            <AlignVerticalJustifyCenter className="size-3" strokeWidth={1.75} />
          </IconToggle>
          <IconToggle
            active={block.verticalAlign === "bottom"}
            onClick={() => onChange({ verticalAlign: "bottom" })}
            title="Align Bottom"
          >
            <AlignVerticalJustifyEnd className="size-3" strokeWidth={1.75} />
          </IconToggle>
        </>
      ) : null}

      <Divider />

      <LineSpacingMenu
        value={block.lineHeight ?? defaultLine}
        onChange={(lineHeight) => onChange({ lineHeight })}
        paragraphSpacing={
          isDocs ? view?.docsParagraphSpacing !== false : undefined
        }
        onToggleParagraphSpacing={
          isDocs && onChangeView
            ? () =>
                onChangeView({
                  docsParagraphSpacing: view?.docsParagraphSpacing === false,
                })
            : undefined
        }
      />

      {allowLists ? (
        <>
          <ListPresetMenu
            kind="bullet"
            active={block.listStyle === "bullet"}
            variant={block.listVariant ?? 0}
            onPick={(variant) =>
              onChange({
                listStyle: "bullet",
                listVariant: variant,
                listChecked: false,
              })
            }
            onClear={() => onChange({ listStyle: "none" })}
          />
          <ListPresetMenu
            kind="number"
            active={block.listStyle === "number"}
            variant={block.listVariant ?? 0}
            onPick={(variant) =>
              onChange({
                listStyle: "number",
                listVariant: variant,
                listChecked: false,
              })
            }
            onClear={() => onChange({ listStyle: "none" })}
          />
          <ListPresetMenu
            kind="check"
            active={block.listStyle === "check"}
            variant={block.listVariant ?? 0}
            onPick={(variant) =>
              onChange({
                listStyle: "check",
                listVariant: variant,
              })
            }
            onClear={() => onChange({ listStyle: "none" })}
          />
        </>
      ) : null}

      {view && onChangeView ? (
        <>
          <Divider />
          <PageBackgroundMenu
            view={view}
            pageIndex={docsPageIndex}
            projectId={projectId}
            onChangeView={onChangeView}
          />
          <IconToggle
            title="Reset page background"
            onClick={() =>
              onChangeView({
                pageColor: "#ffffff",
                pageBackgroundImage: null,
                pageBackgroundByPage: {},
              })
            }
          >
            <RotateCcw className="size-3.5" strokeWidth={1.75} />
          </IconToggle>
        </>
      ) : null}

      {workflowBound && onMarkWorkflowVariable ? (
        <>
          <Divider />
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-[10.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            title={`Turn highlighted text into a ${automationProductLabel(format).variable} (Sheet column)`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onMarkWorkflowVariable()}
          >
            <Variable className="size-3.5" strokeWidth={1.75} />
            Variable
          </button>
        </>
      ) : null}
    </div>
  );
}

function DocsStyleSelect({
  role,
  options,
  onPick,
}: {
  role: DesignTextRole;
  options: { role: DesignTextRole; label: string }[];
  onPick: (role: DesignTextRole) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current =
    options.find((s) => s.role === role) || options[0] || DOCS_STYLES[0]!;

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <button
        type="button"
        title="Paragraph styles"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-w-[6.5rem] items-center justify-between gap-1 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-left text-[11px] text-zinc-800 outline-none hover:bg-zinc-100"
      >
        <span className="truncate">{current.label}</span>
        <ChevronDown className="size-3 shrink-0 text-zinc-400" strokeWidth={2} />
      </button>
      {open ? (
        <ul className="no-scrollbar absolute top-full left-0 z-50 mt-0.5 w-44 overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
          {options.map((s) => {
            const style = defaultTextStyle("docs", s.role);
            return (
              <li key={s.role}>
                <button
                  type="button"
                  className={`block w-full px-2.5 py-1.5 text-left hover:bg-zinc-50 ${
                    s.role === role
                      ? "bg-zinc-100 text-zinc-900"
                      : "text-zinc-800"
                  }`}
                  style={{
                    fontFamily: fontStack(style.fontFamily),
                    fontSize: Math.min(15, 10 + style.fontSize * 0.18),
                    fontWeight: style.fontWeight,
                  }}
                  onClick={() => {
                    onPick(s.role);
                    setOpen(false);
                  }}
                >
                  {s.label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function ColorIconButton({
  title,
  value,
  underline,
  icon,
  allowClear,
  onChange,
  onClear,
}: {
  title: string;
  value: string;
  underline?: boolean;
  icon?: "highlight";
  allowClear?: boolean;
  onChange: (v: string) => void;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <button
        type="button"
        title={title}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-6 cursor-pointer flex-col items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
      >
        {icon === "highlight" ? (
          <Highlighter className="size-3.5" strokeWidth={1.75} />
        ) : (
          <span className="text-[12px] font-semibold leading-none">A</span>
        )}
        <span
          className="mt-px h-[3px] w-3.5 rounded-sm"
          style={{
            background:
              value === "#ffffff" && icon === "highlight"
                ? "transparent"
                : value,
            boxShadow:
              value === "#ffffff" && icon === "highlight"
                ? "inset 0 0 0 1px #d4d4d8"
                : undefined,
          }}
        />
        {underline ? null : null}
      </button>
      {open ? (
        <div className="absolute top-full left-0 z-50 mt-0.5 w-40 rounded-md border border-zinc-200 bg-white p-2 shadow-lg">
          <input
            ref={inputRef}
            type="color"
            value={value === "#ffffff" && icon === "highlight" ? "#fff59d" : value}
            onChange={(e) => onChange(e.target.value)}
            className="h-8 w-full cursor-pointer rounded border border-zinc-200"
          />
          {allowClear ? (
            <button
              type="button"
              className="mt-1.5 w-full cursor-pointer rounded px-2 py-1 text-left text-[11px] text-zinc-600 hover:bg-zinc-50"
              onClick={() => {
                onClear?.();
                setOpen(false);
              }}
            >
              None
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function LineSpacingMenu({
  value,
  onChange,
  paragraphSpacing,
  onToggleParagraphSpacing,
}: {
  value: number;
  onChange: (n: number) => void;
  paragraphSpacing?: boolean;
  onToggleParagraphSpacing?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current =
    DESIGN_LINE_SPACINGS.find((lh) => Math.abs(lh.value - value) < 0.001)
      ?.label || String(value);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <button
        type="button"
        title="Line Spacing"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-5 cursor-pointer items-center gap-0.5 rounded px-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100"
      >
        <span>Spacing</span>
        <span className="tabular-nums text-zinc-400">{current}</span>
        <ChevronDown className="size-2.5 text-zinc-400" strokeWidth={2} />
      </button>
      {open ? (
        <ul className="absolute top-full left-0 z-50 mt-0.5 w-48 overflow-hidden rounded-md border border-zinc-200 bg-white py-0.5 shadow-lg">
          {DESIGN_LINE_SPACINGS.map((lh) => {
            const active = Math.abs(lh.value - value) < 0.001;
            return (
            <li key={lh.value}>
              <button
                type="button"
                className={`flex w-full items-center gap-2 px-2 py-1 text-left text-[10px] hover:bg-zinc-50 ${
                  active ? "text-zinc-900" : "text-zinc-700"
                }`}
                onClick={() => {
                  onChange(lh.value);
                  setOpen(false);
                }}
              >
                <span className="w-3 text-[10px] text-zinc-400">
                  {active ? "✓" : ""}
                </span>
                {lh.label}
              </button>
            </li>
            );
          })}
          {onToggleParagraphSpacing ? (
            <>
              <li className="my-0.5 border-t border-zinc-100" />
              <li>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2 py-1 text-left text-[10px] text-zinc-700 hover:bg-zinc-50"
                  onClick={() => {
                    onToggleParagraphSpacing();
                  }}
                >
                  <span className="w-3 text-[10px] text-zinc-400">
                    {paragraphSpacing ? "✓" : ""}
                  </span>
                  Add space between paragraphs
                </button>
              </li>
            </>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function ListPresetMenu({
  kind,
  active,
  variant,
  onPick,
  onClear,
}: {
  kind: "bullet" | "number" | "check";
  active: boolean;
  variant: number;
  onPick: (variant: number) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  const Icon =
    kind === "bullet" ? List : kind === "number" ? ListOrdered : CheckSquare;
  const title =
    kind === "bullet"
      ? "Bulleted list"
      : kind === "number"
        ? "Numbered list"
        : "Checklist";

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <div className="inline-flex overflow-hidden rounded">
        <button
          type="button"
          title={title}
          onClick={() => {
            if (active) onClear();
            else onPick(variant || 0);
          }}
          className={`inline-flex size-6 cursor-pointer items-center justify-center ${
            active
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-zinc-500 hover:bg-zinc-100"
          }`}
        >
          <Icon className="size-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title={`${title} options`}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-6 w-3.5 cursor-pointer items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"
        >
          <ChevronDown className="size-2.5" strokeWidth={2} />
        </button>
      </div>
      {open ? (
        <div className="absolute top-full left-0 z-50 mt-0.5 w-[11.5rem] rounded-md border border-zinc-200 bg-white p-1.5 shadow-lg">
          <div className="grid grid-cols-3 gap-1">
            {(
              kind === "bullet"
                ? DOCS_BULLET_PRESETS
                : kind === "number"
                  ? DOCS_NUMBER_PRESETS
                  : DOCS_CHECK_PRESETS
            ).map((preset: { id: number; label: string }) => (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                className={`flex h-14 flex-col justify-center gap-0.5 rounded border px-1 py-1 text-left hover:bg-zinc-50 ${
                  active && variant === preset.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-zinc-200"
                }`}
                onClick={() => {
                  onPick(preset.id);
                  setOpen(false);
                }}
              >
                {kind === "bullet" ? (
                  <>
                    <span className="text-[10px] text-zinc-700">
                      {docsBulletGlyph(preset.id, 0)} ———
                    </span>
                    <span className="pl-1.5 text-[10px] text-zinc-500">
                      {docsBulletGlyph(preset.id, 1)} ——
                    </span>
                    <span className="pl-3 text-[10px] text-zinc-400">
                      {docsBulletGlyph(preset.id, 2)} —
                    </span>
                  </>
                ) : kind === "number" ? (
                  <>
                    <span className="text-[10px] text-zinc-700">
                      {docsNumberLabel(preset.id, 1, 0)} ——
                    </span>
                    <span className="pl-1.5 text-[10px] text-zinc-500">
                      {docsNumberLabel(preset.id, 1, 1)} —
                    </span>
                    <span className="pl-3 text-[10px] text-zinc-400">
                      {docsNumberLabel(preset.id, 1, 2)}
                    </span>
                  </>
                ) : (
                  <span className="px-0.5 text-[9px] leading-snug text-zinc-600">
                    {preset.id === 0
                      ? "☑ strike"
                      : preset.id === 1
                        ? "☑ plain"
                        : "☐ box"}
                  </span>
                )}
              </button>
            ))}
          </div>
          {active ? (
            <button
              type="button"
              className="mt-1 w-full rounded px-2 py-1 text-left text-[10px] text-zinc-500 hover:bg-zinc-50"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
            >
              Remove list
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PageBackgroundMenu({
  view,
  pageIndex,
  projectId,
  onChangeView,
}: {
  view: DesignViewState;
  pageIndex: number;
  projectId?: string;
  onChangeView: (patch: Partial<DesignViewState>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"page" | "all">("all");
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pageKey = String(pageIndex);
  const override = view.pageBackgroundByPage?.[pageKey];
  const color =
    scope === "page" && override?.color
      ? override.color
      : view.pageColor || "#ffffff";

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  function setColor(next: string) {
    if (scope === "all") {
      onChangeView({ pageColor: next });
      return;
    }
    onChangeView({
      pageBackgroundByPage: {
        ...(view.pageBackgroundByPage || {}),
        [pageKey]: {
          ...(override || {}),
          color: next,
        },
      },
    });
  }

  async function onFile(file: File | null) {
    if (!file || !projectId) return;
    try {
      const entry = await saveProjectUpload({ projectId, file });
      if (scope === "all") {
        onChangeView({ pageBackgroundImage: entry.id });
      } else {
        onChangeView({
          pageBackgroundByPage: {
            ...(view.pageBackgroundByPage || {}),
            [pageKey]: {
              ...(override || {}),
              image: entry.id,
            },
          },
        });
      }
    } catch {
      /* ignore */
    }
  }

  function clearImage() {
    if (scope === "all") {
      onChangeView({ pageBackgroundImage: null });
    } else {
      onChangeView({
        pageBackgroundByPage: {
          ...(view.pageBackgroundByPage || {}),
          [pageKey]: {
            ...(override || {}),
            image: null,
          },
        },
      });
    }
  }

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <button
        type="button"
        title="Page background"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-100"
      >
        <PaintBucket className="size-3.5" strokeWidth={1.75} />
      </button>
      {open ? (
        <div className="absolute top-full right-0 z-50 mt-0.5 w-52 rounded-md border border-zinc-200 bg-white p-2.5 shadow-lg">
          <p className="mb-1.5 text-[10px] font-medium text-zinc-500 uppercase">
            Page background
          </p>
          <div className="mb-2 grid grid-cols-2 gap-1">
            {(["page", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={`rounded px-2 py-1 text-[10px] font-medium ${
                  scope === s
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                }`}
                onClick={() => setScope(s)}
              >
                {s === "page" ? "This Page" : "All Pages"}
              </button>
            ))}
          </div>
          <label className="mb-2 flex items-center justify-between gap-2 text-[11px] text-zinc-600">
            Color
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="size-6 cursor-pointer rounded border border-zinc-200"
            />
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            disabled={!projectId}
            className="mb-1 flex w-full cursor-pointer items-center gap-1.5 rounded border border-zinc-200 px-2 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
            onClick={() => fileRef.current?.click()}
          >
            <ImageIcon className="size-3.5" strokeWidth={1.75} />
            Upload image
          </button>
          <button
            type="button"
            className="w-full cursor-pointer rounded px-2 py-1 text-left text-[10px] text-zinc-500 hover:bg-zinc-50"
            onClick={clearImage}
          >
            Clear background image
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FontFamilySelect({
  value,
  onChange,
}: {
  value: DesignFontId;
  onChange: (id: DesignFontId) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = DESIGN_FONTS.find((f) => f.id === value) || DESIGN_FONTS[0]!;

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <button
        type="button"
        title="Font"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-w-[7.5rem] max-w-[10rem] items-center justify-between gap-1 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-left text-[11px] text-zinc-800 outline-none hover:bg-zinc-100"
        style={{ fontFamily: current.stack }}
      >
        <span className="truncate">{current.label}</span>
        <ChevronDown className="size-3 shrink-0 text-zinc-400" strokeWidth={2} />
      </button>
      {open ? (
        <ul className="no-scrollbar absolute top-full left-0 z-50 mt-0.5 max-h-56 w-48 overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
          {DESIGN_FONTS.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className={`block w-full truncate px-2.5 py-1.5 text-left text-[12px] hover:bg-zinc-50 ${
                  f.id === value
                    ? "bg-zinc-100 text-zinc-900"
                    : "text-zinc-800"
                }`}
                style={{ fontFamily: f.stack }}
                onClick={() => {
                  onChange(f.id);
                  setOpen(false);
                }}
              >
                {f.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function FontSizeControl({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (n: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setTimeout(
      () => setDraft(value == null ? "" : String(value)),
      0,
    );
    return () => window.clearTimeout(id);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  function commit(raw: string) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1) {
      setDraft(value == null ? "" : String(value));
      return;
    }
    const clamped = Math.max(6, Math.min(300, Math.round(n * 10) / 10));
    onChange(clamped);
    setDraft(String(clamped));
  }

  function nudge(delta: number) {
    const base = value ?? 11;
    const next = Math.max(6, Math.min(300, Math.round((base + delta) * 10) / 10));
    setDraft(String(next));
    onChange(next);
  }

  return (
    <div ref={rootRef} className="relative" data-font-menu>
      <div className="inline-flex items-center overflow-hidden rounded bg-zinc-100/80">
        <button
          type="button"
          title="Decrease font size"
          className="flex h-full w-5 cursor-pointer items-center justify-center text-zinc-500 hover:bg-zinc-200/80"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => nudge(-1)}
        >
          −
        </button>
        <input
          type="text"
          inputMode="decimal"
          value={draft}
          title="Font size (pt)"
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(draft);
              setOpen(false);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="no-spin w-8 border-0 bg-transparent px-0.5 py-1 text-center text-[10.5px] outline-none"
        />
        <button
          type="button"
          title="Increase font size"
          className="flex h-full w-5 cursor-pointer items-center justify-center text-zinc-500 hover:bg-zinc-200/80"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => nudge(1)}
        >
          +
        </button>
      </div>
      {open ? (
        <ul className="no-scrollbar absolute top-full left-0 z-50 mt-0.5 max-h-48 w-14 overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
          {DESIGN_FONT_SIZE_PRESETS.map((s) => (
            <li key={s}>
              <button
                type="button"
                className={`block w-full px-2 py-1 text-center text-[11px] hover:bg-zinc-50 ${
                  s === value
                    ? "bg-zinc-100 font-medium text-zinc-900"
                    : "text-zinc-800"
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(s);
                  setDraft(String(s));
                  setOpen(false);
                }}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Divider() {
  return <span className="mx-0.5 h-4 w-px bg-zinc-200" />;
}

function IconToggle({
  active,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex size-5 cursor-pointer items-center justify-center rounded ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-500 hover:bg-zinc-100"
      }`}
    >
      {children}
    </button>
  );
}
