import type { ReactNode } from 'react';
import CountUp from '../CountUp';
import type { CountRow, Funnel, Group } from './types';

export const ym = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;
export const md = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(v >= 99.95 || v === 0 ? 0 : 1)}%`);
export const num = (n: number) => n.toLocaleString('ja-JP');

/**
 * 表の見出しを、きりの良いところでだけ折り返す。
 * 「-」「→」の後ろと「（」の前で折り返してよいことにする（例：「アンケート-｜回答」「エントリー日｜（年、月）」）。
 * 区切りの中（例：「（年、月）」）では折り返さない。
 */
export function HeadLabel({ text }: { text: string }) {
  const parts = text.split(/(?<=[-→])|(?=（)/);
  return (
    <>
      {parts.map((t, i) => (
        <span key={i}>
          {i > 0 && <wbr />}
          <span className="head-part">{t}</span>
        </span>
      ))}
    </>
  );
}

/** 赤い見出し帯つきの区画（元のBIと同じ見出しの形） */
export function Section(p: { title: string; tone?: 'red' | 'navy' | 'teal'; note?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sec">
      <div className="sec-head">
        <h2 className={`chip ${p.tone ?? 'red'}`}>{p.title}</h2>
        {p.note && <span className="sec-note">{p.note}</span>}
        {p.aside && <span className="sec-aside">{p.aside}</span>}
      </div>
      {p.children}
    </section>
  );
}

export function Hidden({ n, height }: { n?: number; height: number }) {
  return (
    <div className="hidden-note" style={{ minHeight: height }}>
      対象が{n ?? 5}人未満のため表示していません
    </div>
  );
}

export function Skeleton({ height }: { height: number }) {
  return <div className="skeleton" style={{ height }} aria-label="読み込み中" />;
}

/** 進捗の帯：段階ごとの人数（下に1つ前からの通過率）と、その段階の下に待ち人数。
 *  画面の横幅いっぱいに収め、横スクロールはさせない（狭い画面では段階を折り返す） */
/** 段階の名前から、上に出すまとまり（説明会・1次選考など）の名前を決める */
function phaseOf(label: string): string {
  if (label === 'エントリー') return '応募';
  if (/^(内定|入社)/.test(label)) return '内定';
  const head = label.split('-')[0];
  return /^\d次$/.test(head) ? `${head}選考` : head === '最終' ? '最終選考' : head;
}

export function FunnelStrip({ data, target, achievement, from, phases }: { data: Funnel; target?: number | null; achievement?: number | null; from?: string; phases?: boolean }) {
  const start = from ? Math.max(0, data.stages.findIndex((s) => s.key === from)) : 0;
  const stages = data.stages.slice(start);
  const withTarget = target !== undefined;
  const waitOf = (key: string) => data.waiting.find((w) => w.column === key);
  // まとまりの帯（隣り合う同じ名前の段階を1本にする）
  const bands: { name: string; span: number }[] = [];
  if (phases) for (const s of stages) {
    const name = phaseOf(s.label);
    if (bands.at(-1)?.name === name) bands.at(-1)!.span++;
    else bands.push({ name, span: 1 });
  }
  return (
    <div className={`strip-box${phases ? ' fresh' : ''}`}>
      {phases && (
        <div className="strip-phases" style={{ ['--n' as string]: stages.length + (withTarget ? 1 : 0) }}>
          {bands.map((b, i) => (
            <div key={i} className={`phase${i % 2 ? ' alt' : ''}`} style={{ gridColumn: `span ${b.span}` }}>
              {b.name}
            </div>
          ))}
        </div>
      )}
      <div className="strip" style={{ ['--n' as string]: stages.length + (withTarget ? 1 : 0) }}>
        {stages.map((s, i) => {
          const w = waitOf(s.key);
          return (
            <div key={s.key} className="stage">
              <div className="stage-label">{s.label}</div>
              <div className="stage-num">
                <CountUp value={s.count} />
              </div>
              <div className="stage-rate">{i === 0 && start === 0 ? '' : phases ? <span className={`rate-chip${(s.rateFromPrev ?? 0) >= 70 ? ' hi' : ''}`}>{pct(s.rateFromPrev)}</span> : pct(s.rateFromPrev)}</div>
              <div className="stage-wait">
                {w && (
                  <div className={`wait ${w.kind}${phases ? (/参加前/.test(w.label) ? ' tone-red' : ' tone-blue') : ''}`}>
                    <div className="wait-label">{w.label}</div>
                    <div className="wait-num">{num(w.count)}</div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {withTarget && (
          <div className="stage goal">
            <div className="stage-label">目標数</div>
            <div className="stage-num">{target ?? '—'}</div>
            <div className="stage-rate">&nbsp;</div>
            <div className="stage-wait">
              <div className={`goal-rate${achievement !== null && achievement !== undefined && achievement < 100 ? ' low' : ''}`}>
                <div className="goal-rate-label">達成率</div>
                <div className="goal-rate-num">{pct(achievement)}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** グループ（職種・偏差値帯）ごとの進捗を縦に並べる */
export function GroupStrips({ groups, withTarget, tone }: { groups: Group[]; withTarget?: boolean; tone?: (i: number) => 'red' | 'navy' | 'teal' }) {
  return (
    <>
      {groups.map((g, i) => (
        <Section key={g.name} title={g.name} tone={tone ? tone(i) : i === 0 ? 'red' : 'navy'}>
          {g.suppressed ? (
            <Hidden height={150} />
          ) : (
            <FunnelStrip data={g} target={withTarget ? (g.target ?? null) : undefined} achievement={g.achievement} />
          )}
        </Section>
      ))}
    </>
  );
}

export function heat(v: number, max: number, hue: 'navy' | 'teal' | 'violet') {
  // 濃くなりすぎないように上限を抑え、色は青・青緑・すみれの落ち着いた色にする
  const a = max > 0 ? 0.04 + (v / max) * 0.5 : 0.04;
  const rgb = hue === 'navy' ? '26,74,156' : hue === 'teal' ? '15,163,154' : '109,91,208';
  return { background: `rgba(${rgb},${a.toFixed(2)})`, color: a > 0.4 ? '#fff' : '#1B2433' };
}

/** 月や面接官ごとの人数・通過率の表 */
export function CountTable(p: {
  head: string;
  stages: { key: string; label: string }[];
  rows: CountRow[];
  total?: CountRow;
  kind: 'counts' | 'rates';
  name?: (s: string) => string;
}) {
  const rows = p.total ? [...p.rows, p.total] : p.rows;
  const name = p.name ?? ((s: string) => s);
  return (
    <div className="tbl-wrap">
      <table className="dt">
        <colgroup>
          <col className="c-name" />
          {p.stages.map((s, i) => (p.kind === 'rates' && i === 0 ? null : <col key={s.key} />))}
        </colgroup>
        <thead>
          <tr>
            <th>
              <HeadLabel text={p.head} />
            </th>
            {p.stages.map((s, i) =>
              p.kind === 'rates' && i === 0 ? null : (
                <th key={s.key} className="num">
                  <HeadLabel text={p.kind === 'rates' ? `Δ${s.label}率` : s.label} />
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className={r === p.total ? 'total' : ''}>
              <th scope="row">{r === p.total ? r.name : name(r.name)}</th>
              {r.suppressed ? (
                <td colSpan={p.stages.length} className="muted small">
                  少人数のため非表示
                </td>
              ) : (
                r.counts.map((c, i) =>
                  p.kind === 'counts' ? (
                    <td key={i} className="num">
                      {num(c)}
                    </td>
                  ) : i === 0 ? null : (
                    <td key={i} className={`num${r.rates[i] !== null && r.rates[i]! < 50 ? ' low' : ''}`}>
                      {pct(r.rates[i])}
                    </td>
                  ),
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
