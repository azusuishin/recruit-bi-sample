import { useEffect, useState } from 'react';

/** 偏差値の範囲を2つのつまみで選ぶバー（元のBIの「偏差値」スライダーと同じ使い方） */
export default function RangeSlider(p: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: [string, string];
  onChange: (v: [string, string]) => void;
}) {
  const step = p.step ?? 0.5;
  const toNum = (v: string, d: number) => (v === '' ? d : Number(v));
  const [lo, setLo] = useState(toNum(p.value[0], p.min));
  const [hi, setHi] = useState(toNum(p.value[1], p.max));

  // 外から解除されたときに追従する
  useEffect(() => {
    setLo(toNum(p.value[0], p.min));
    setHi(toNum(p.value[1], p.max));
  }, [p.value[0], p.value[1], p.min, p.max]);

  // つまみを離したときだけ絞り込む（動かしている間は通信しない）
  const commit = (a: number, b: number) => p.onChange([a <= p.min ? '' : String(a), b >= p.max ? '' : String(b)]);
  const span = Math.max(1, p.max - p.min);
  const left = ((lo - p.min) / span) * 100;
  const right = ((hi - p.min) / span) * 100;

  return (
    <div className={`range-slider${lo > p.min || hi < p.max ? ' on' : ''}`}>
      <div className="rs-head">
        <span className="ms-label">{p.label}</span>
        <span className="rs-value">
          {lo.toFixed(1)} 〜 {hi.toFixed(1)}
        </span>
      </div>
      <div className="rs-track">
        <div className="rs-fill" style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }} />
        <input
          type="range"
          aria-label={`${p.label}の下限`}
          min={p.min}
          max={p.max}
          step={step}
          value={lo}
          onChange={(e) => setLo(Math.min(Number(e.target.value), hi))}
          onPointerUp={() => commit(lo, hi)}
          onKeyUp={() => commit(lo, hi)}
        />
        <input
          type="range"
          aria-label={`${p.label}の上限`}
          min={p.min}
          max={p.max}
          step={step}
          value={hi}
          onChange={(e) => setHi(Math.max(Number(e.target.value), lo))}
          onPointerUp={() => commit(lo, hi)}
          onKeyUp={() => commit(lo, hi)}
        />
      </div>
      <div className="rs-scale">
        <span>{p.min}</span>
        <span>{p.max}</span>
      </div>
    </div>
  );
}
