export interface ChipOption {
  value: string;
  label: string;
  className?: string;
}

interface Props {
  options: ChipOption[];
  selected: string[];
  onToggle: (value: string) => void;
  label: string;
}

/** 可多選的標籤按鈕群組（aria-pressed 表示是否勾選） */
export function ChipGroup({ options, selected, onToggle, label }: Props) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`chip-btn${o.className ? ' ' + o.className : ''}`}
          aria-pressed={selected.includes(o.value)}
          onClick={() => onToggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
