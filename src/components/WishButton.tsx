// 想要標記按鈕（規劃 14.3）：圓形外框；已標記＝實心紅愛心，未標記＝空心愛心
interface Props {
  on: boolean;
  onToggle: () => void;
  label: string;
  className?: string;
}

export function WishButton({ on, onToggle, label, className = '' }: Props) {
  return (
    <button
      type="button"
      className={`wish-btn${on ? ' on' : ''} ${className}`.trim()}
      aria-pressed={on}
      aria-label={`${label} 想要`}
      title={on ? '取消想要' : '標記為想要'}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.5s-7.5-4.6-9.3-9.1C1.5 8.3 3.4 5 6.7 5c2.1 0 3.6 1.2 5.3 3.1C13.7 6.2 15.2 5 17.3 5c3.3 0 5.2 3.3 4 6.4-1.8 4.5-9.3 9.1-9.3 9.1z" />
      </svg>
    </button>
  );
}
