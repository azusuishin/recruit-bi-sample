import { useEffect, useRef, useState } from 'react';

/** 絞り込みのプルダウン（複数選択・検索つき） */
export default function MultiSelect(p: {
  label: string;
  values: { value: string; count: number | null }[];
  selected: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const shown = p.values.filter((v) => v.value.includes(q)).slice(0, 200);
  const toggle = (v: string) => p.onChange(p.selected.includes(v) ? p.selected.filter((x) => x !== v) : [...p.selected, v]);
  const summary = p.selected.length === 0 ? 'すべて' : p.selected.length === 1 ? p.selected[0] : `${p.selected.length}件を選択`;

  return (
    <div className="ms" ref={box}>
      <button type="button" className={`ms-btn${p.selected.length ? ' on' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)} title={`${p.label}：${summary}`}>
        <span className="ms-label">{p.label}</span>
        <span className="ms-value">{summary}</span>
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" />
        </svg>
      </button>
      {open && (
        <div className="ms-pop" role="dialog" aria-label={`${p.label}で絞り込む`}>
          {p.values.length > 8 && <input className="ms-search" placeholder="検索" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />}
          <div className="ms-list">
            {shown.map((v) => (
              <label key={v.value} className="ms-item">
                <input type="checkbox" checked={p.selected.includes(v.value)} onChange={() => toggle(v.value)} />
                <span className="ms-name">{v.value}</span>
                <span className="ms-count">{v.count === null ? '少数' : v.count.toLocaleString('ja-JP')}</span>
              </label>
            ))}
            {shown.length === 0 && <div className="ms-empty">該当なし</div>}
          </div>
          <div className="ms-foot">
            <button type="button" className="link" onClick={() => p.onChange([])}>
              選択を解除
            </button>
            <button type="button" className="ms-ok" onClick={() => setOpen(false)}>
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
