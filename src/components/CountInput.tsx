import { useEffect, useState } from 'react';
import { toCount } from '../lib/db';

interface Props {
  value: number;
  onChange: (v: number) => void;
  label: string;
  compact?: boolean;
}

/** 只接受 0 以上整數的數量輸入（小數或非數字在離開欄位時自動修正） */
export function CountInput({ value, onChange, label, compact }: Props) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw: string) => {
    const n = toCount(raw);
    setText(String(n));
    if (n !== value) onChange(n);
  };
  return (
    <div className={`count-input${compact ? ' compact' : ''}`} role="group" aria-label={label} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={`${label}減少`} disabled={value <= 0} onClick={() => onChange(value - 1)}>
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" aria-label={`${label}增加`} onClick={() => onChange(value + 1)}>
        ＋
      </button>
    </div>
  );
}
