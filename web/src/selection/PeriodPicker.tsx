import { useEffect, useRef, useState } from 'react';

/** 期間（エントリー日）の絞り込み。ほかの絞り込みと同じ幅のボタンにして、開いた中で日付を選ぶ */
export default function PeriodPicker(p: { from: string; to: string; min?: string; max?: string; onChange: (from: string, to: string) => void }) {
  const [open, setOpen] = useState(false);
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
  const fmt = (d: string) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '');
  const summary = p.from || p.to ? `${fmt(p.from) || '最初'}〜${fmt(p.to) || '最新'}` : 'すべて';
  const on = !!(p.from || p.to);
  return (
    <div className="ms" ref={box}>
      <button type="button" className={`ms-btn${on ? ' on' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)} title="期間（エントリー日）">
        <span className="ms-label">期間（エントリー日）</span>
        <span className="ms-value">{summary}</span>
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" />
        </svg>
      </button>
      {open && (
        <div className="ms-pop period-pop" role="dialog" aria-label="期間で絞り込む">
          <label className="period-row">
            <span>開始</span>
            <input type="date" min={p.min} max={p.max} value={p.from} onChange={(e) => p.onChange(e.target.value, p.to)} />
          </label>
          <label className="period-row">
            <span>終了</span>
            <input type="date" min={p.min} max={p.max} value={p.to} onChange={(e) => p.onChange(p.from, e.target.value)} />
          </label>
          <div className="ms-foot">
            <button type="button" className="link" onClick={() => p.onChange('', '')}>
              解除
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
