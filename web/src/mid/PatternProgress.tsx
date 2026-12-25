import { Card, days, HiddenNote, INK, num, pct, Skel, useMetric } from './pages';
import type { Hidden, PatternProgress as Progress } from './types';

/**
 * 選考フローのパターンごとに、選考がどこまで進んでいるか。
 * 中途DNTのすりあわせ（12/24）：「選考フローパターン別に進捗見れるのありがたい」。
 * パターンの数え方（数える選考）は、上の「選考フロー」の設定に従う。
 */
export function PatternProgressCard({ q, onError }: { q: string; onError: (m: string) => void }) {
  const d = useMetric<({ suppressed: false; progress: Progress | null } | Hidden)>('midFlow', q, onError);
  if (!d) return <Skel h={300} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const p = d.progress;
  if (!p) return null;
  const done = (s: string) => s === '内定承諾';
  return (
    <Card title="パターンごとの進み方" flush>
      <div className="mid-scroll">
        <table className="mid-t pattern-prog">
          <thead>
            <tr>
              <th rowSpan={2}>パターン</th>
              <th rowSpan={2}>人数</th>
              <th className="grp" colSpan={p.columns.length}>
                段階ごとの人数（下は通過率）
              </th>
              <th className="grp" colSpan={p.states.length}>
                いまの状態
              </th>
              <th rowSpan={2}>
                {p.daysLabel || '日数'}
                <small>中央値</small>
              </th>
            </tr>
            <tr>
              {p.columns.map((c) => (
                <th key={c.key}>{c.label}</th>
              ))}
              {p.states.map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) =>
              r.suppressed ? (
                <tr key={r.label} className="muted-row">
                  <th className="wrap">{r.label}</th>
                  <td className="n" colSpan={p.columns.length + p.states.length + 2}>
                    人数が少ないため表示していません
                  </td>
                </tr>
              ) : (
                <tr key={r.label}>
                  <th className="wrap">{r.label}</th>
                  <td className="n strong">{num(r.count)}</td>
                  {r.counts.map((c, i) => {
                    const v = r.rates[i];
                    const few = r.bases[i] < p.smallRate;
                    return (
                      <td key={i} className="n">
                        {num(c)}
                        {v !== null && <small title={`${num(r.nums[i])}人 ÷ ${num(r.bases[i])}人`} style={{ color: few ? '#8A93A3' : v < 50 ? '#C2410C' : '#0F766E' }}>{pct(v)}</small>}
                      </td>
                    );
                  })}
                  {r.states.map((c, i) => (
                    <td key={i} className="n" style={{ color: c ? (done(p.states[i]) ? '#0F766E' : INK) : '#8A93A3' }}>
                      {c ? num(c) : '—'}
                    </td>
                  ))}
                  <td className="n" style={{ color: r.daysN < p.smallRate ? '#8A93A3' : INK }}>
                    {days(r.days)}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      <p className="mid-note pad">
        多い順に{p.rows.length}パターン{p.rest ? `（ほかのパターン ${num(p.rest)}人）` : ''}。数える選考を通っていない人（書類で終わった人など）{num(p.none)}人は除いています。通過率が50%未満は橙、灰色は{p.smallRate}人未満でぶれやすい値です
      </p>
    </Card>
  );
}
