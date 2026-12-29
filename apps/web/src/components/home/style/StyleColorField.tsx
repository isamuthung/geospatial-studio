const HEX = /^#([0-9a-fA-F]{6})$/;

export function StyleColorField({
  value,
  defaultValue,
  onChange,
}: {
  value: string;
  defaultValue: string;
  onChange: (hex: string) => void;
}) {
  const current = HEX.test(value) ? value : defaultValue;
  const dirty = current.toLowerCase() !== defaultValue.toLowerCase();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="color"
        value={current}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-9 cursor-pointer appearance-none rounded-md border border-zinc-200 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-none"
        aria-label="Default color"
      />
      <input
        value={current}
        onChange={(e) => {
          const next = e.target.value.trim();
          if (HEX.test(next)) onChange(next);
        }}
        className="w-[7.5rem] rounded-md border border-zinc-200 px-2 py-1 font-mono text-[11px] outline-none focus:border-zinc-400"
        spellCheck={false}
      />
      {dirty ? (
        <button
          type="button"
          onClick={() => onChange(defaultValue)}
          className="text-[11px] text-zinc-500 hover:text-zinc-800"
        >
          Reset default
        </button>
      ) : (
        <span className="text-[10px] text-zinc-400">Default · editable</span>
      )}
    </div>
  );
}
