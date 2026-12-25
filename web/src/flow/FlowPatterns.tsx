import { useEffect, useMemo, useState } from 'react';
import { api, saveSettings } from '../api';
import { useSettingsRev } from '../useSettingsRev';
import './flow.css';

/** 選考フローのパターン（新卒・中途で共通）。数え方の設定画面とプレビューつき */

export interface FlowSettings {
  counted: string[];
  merge: string[];
}
interface Pattern {
  steps: string[];
  suppressed: boolean;
  count?: number;
  share?: number | null;
  offer?: number;
  accept?: number;
  offerRate?: number | null;
}
export interface FlowData {
  suppressed: false;
  kinds: { name: string; count: number; repeated: number }[];
  saved: FlowSettings;
  preview: boolean;
  settings: FlowSettings;
  patternCount: number;
  total: number;
  none: number;
  top5Share: number | null;
  patterns: Pattern[];
  others: { patterns: number; count: number } | null;
  longest: number;
}

const num = (n: number) => n.toLocaleString('ja-JP');
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
const COLORS = ['#0F766E', '#2F6FB2', '#C99A2E', '#7A5BA8', '#E5502B', '#5E8C61', '#A0522D', '#3C8DA8', '#D07A9A', '#6B675E'];

function withSettings(q: string, s: FlowSettings) {
  const p = new URLSearchParams(q);
  p.set('preview', '1');
  for (const c of s.counted) p.append('counted', c);
  for (const m of s.merge) p.append('merge', m);
  return p.toString();
}

function Chain({ steps, color }: { steps: string[]; color: (n: string) => string }) {
  return (
    <span className="flow-chain">
      {steps.map((s, i) => (
        <span key={i} className="flow-step-wrap">
          {i > 0 && <span className="flow-arrow" aria-hidden="true">→</span>}
          <span className="flow-step" style={{ borderColor: color(s), color: color(s) }}>
            {s}
          </span>
        </span>
      ))}
    </span>
  );
}

export default function FlowPatterns(p: { metric: string; q: string; clientId: string; canEdit: boolean; onError: (m: string) => void; tone?: 'mid' | 'sel' }) {
  const [data, setData] = useState<FlowData>();
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    api<FlowData>(`/api/metrics/${p.metric}?${p.q}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && p.onError(e.message));
    return () => {
      alive = false;
    };
  }, [p.metric, p.q, version]);

  const color = useMemo(() => {
    const names = data?.kinds.map((k) => k.name) ?? [];
    return (n: string) => COLORS[Math.max(0, names.indexOf(n)) % COLORS.length];
  }, [data]);

  if (!data) return <div className="flow-skel" />;
  const s = data.saved;
  const max = Math.max(...data.patterns.map((x) => x.count ?? 0), 1);
  return (
    <div className={`flow flow-${p.tone ?? 'mid'}`}>
      <section className="flow-card">
        <div className="flow-head">
          <div>
            <h2>選考フローのパターン</h2>
            <p className="flow-lead">
              <b className="flow-big">{num(data.patternCount)}</b> パターン（数える選考を通った {num(data.total)}人）
              {data.top5Share !== null && <>。上位5つで {pct(data.top5Share)}</>}
            </p>
            <p className="flow-note">
              数える選考：{s.counted.length ? s.counted.join('・') : 'なし'}
              {s.merge.length > 0 && <>　／　続いたら1回：{s.merge.join('・')}</>}
            </p>
          </div>
          <button className="flow-btn" onClick={() => setOpen(true)}>
            {p.canEdit ? '数え方を変える' : '数え方を見る'}
          </button>
        </div>
        <div className="flow-scroll">
          <table className="flow-t">
            <thead>
              <tr>
                <th>#</th>
                <th className="l">パターン</th>
                <th>人数</th>
                <th className="flow-barcol" />
                <th>内定</th>
                <th>内定率</th>
                <th>内定承諾</th>
              </tr>
            </thead>
            <tbody>
              {data.patterns.map((x, i) => (
                <tr key={x.steps.join('/')}>
                  <td className="n muted">{i + 1}</td>
                  <td className="l">
                    <Chain steps={x.steps} color={color} />
                  </td>
                  {x.suppressed ? (
                    <td colSpan={5} className="muted">少人数のため伏せています</td>
                  ) : (
                    <>
                      <td className="n strong">{num(x.count!)}</td>
                      <td className="flow-barcol">
                        <span className="flow-bar" style={{ width: `${(x.count! / max) * 100}%` }} />
                        <small>{pct(x.share)}</small>
                      </td>
                      <td className="n">{num(x.offer!)}</td>
                      <td className="n">{pct(x.offerRate)}</td>
                      <td className="n">{num(x.accept!)}</td>
                    </>
                  )}
                </tr>
              ))}
              {data.others && (
                <tr>
                  <td />
                  <td className="l muted" colSpan={6}>
                    ほか {num(data.others.patterns)}パターン（{num(data.others.count)}人）
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="flow-note pad">
          パターンは、数える選考だけを通った順に並べたものです。数える選考を1つも通っていない人（エントリーだけ・書類で終わった人など）：{num(data.none)}人。年度と絞り込みは画面の上の条件のままです。
        </p>
      </section>
      {open && (
        <FlowSettingsPanel
          metric={p.metric}
          q={p.q}
          clientId={p.clientId}
          canEdit={p.canEdit}
          data={data}
          color={color}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setVersion((v) => v + 1);
          }}
          onError={p.onError}
        />
      )}
    </div>
  );
}

/** 数え方の設定。チェックを変えると、保存する前に何パターンになるかを見られる */
function FlowSettingsPanel(p: {
  metric: string;
  q: string;
  clientId: string;
  canEdit: boolean;
  data: FlowData;
  color: (n: string) => string;
  onClose: () => void;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const kinds = p.data.kinds;
  const [s, setS] = useState<FlowSettings>({ counted: [...p.data.saved.counted], merge: [...p.data.saved.merge] });
  const [preview, setPreview] = useState<FlowData>(p.data);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    const t = setTimeout(() => {
      api<FlowData>(`/api/metrics/${p.metric}?${withSettings(p.q, s)}`)
        .then((d) => alive && setPreview(d))
        .catch((e) => alive && p.onError(e.message))
        .finally(() => alive && setBusy(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [s]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const rev = useSettingsRev(p.clientId, 'flow');
  const toggle = (key: 'counted' | 'merge', name: string) =>
    setS((cur) => ({ ...cur, [key]: cur[key].includes(name) ? cur[key].filter((x) => x !== name) : [...cur[key], name] }));
  const names = kinds.map((k) => k.name);
  const presets: [string, string[]][] = [
    ['1次と最終だけ', names.filter((n) => /^(1次|１次|一次)/.test(n) || /^最終面接$/.test(n))],
    ['面接をすべて', names.filter((n) => n.includes('面接'))],
    ['面談・面接をすべて', names.filter((n) => n.includes('面接') || n.includes('面談'))],
    ['すべての選考', names],
  ];
  const changed = JSON.stringify([...s.counted].sort()) !== JSON.stringify([...p.data.saved.counted].sort()) || JSON.stringify([...s.merge].sort()) !== JSON.stringify([...p.data.saved.merge].sort());

  async function save(value: FlowSettings | null) {
    setSaving(true);
    try {
      await saveSettings(p.clientId, 'flow', value, { baseRev: rev.current });
      p.onSaved();
    } catch (e) {
      p.onError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const diff = preview.patternCount - p.data.patternCount;
  return (
    <div className="flow-modal" role="dialog" aria-modal="true" aria-label="選考フローの数え方" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="flow-panel">
        <div className="flow-panel-head">
          <div>
            <h2>選考フローの数え方</h2>
            <p className="flow-note">チェックを入れた選考だけを、パターンの違いとして数えます。チェックの無い選考は、通っていても無いものとして扱います。</p>
          </div>
          <button className="flow-x" onClick={p.onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        <div className="flow-panel-body">
          <div className="flow-col">
            <div className="flow-presets" role="group" aria-label="よく使う数え方">
              {presets.map(([label, list]) => (
                <button key={label} disabled={!p.canEdit} onClick={() => setS((cur) => ({ ...cur, counted: list }))}>
                  {label}
                </button>
              ))}
            </div>
            <table className="flow-kinds">
              <thead>
                <tr>
                  <th className="l">選考</th>
                  <th>通った人</th>
                  <th>数える</th>
                  <th>続いたら1回</th>
                </tr>
              </thead>
              <tbody>
                {kinds.map((k) => {
                  const on = s.counted.includes(k.name);
                  return (
                    <tr key={k.name} className={on ? 'on' : ''}>
                      <th className="l">
                        <span className="flow-dot" style={{ background: p.color(k.name) }} />
                        {k.name}
                      </th>
                      <td className="n">{num(k.count)}人</td>
                      <td className="c">
                        <input type="checkbox" aria-label={`${k.name}を数える`} checked={on} disabled={!p.canEdit} onChange={() => toggle('counted', k.name)} />
                      </td>
                      <td className="c">
                        {k.repeated > 0 ? (
                          <label className="flow-merge">
                            <input type="checkbox" checked={s.merge.includes(k.name)} disabled={!p.canEdit || !on} onChange={() => toggle('merge', k.name)} />
                            <small>{num(k.repeated)}人が続けて2回以上</small>
                          </label>
                        ) : (
                          <small className="muted">—</small>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="flow-note">「続いたら1回」：カジュアル面談のように続けて何回も行う選考を、続いている間は1回として数えます。間に別の選考がはさまったら、別の回として数えます。</p>
          </div>
          <div className={`flow-col flow-preview${busy ? ' busy' : ''}`} aria-live="polite">
            <span className="flow-lab">いまのチェックだと</span>
            <div className="flow-count">
              <b>{num(preview.patternCount)}</b> パターン
              {changed && diff !== 0 && <span className={diff > 0 ? 'up' : 'down'}>保存済みより {diff > 0 ? `+${diff}` : diff}</span>}
            </div>
            <p className="flow-note">
              数える選考を通った {num(preview.total)}人。上位5つで {pct(preview.top5Share)}。いちばん長いパターンは {preview.longest} ステップ。
            </p>
            <ol className="flow-mini">
              {preview.patterns.slice(0, 10).map((x) => (
                <li key={x.steps.join('/')}>
                  <Chain steps={x.steps} color={p.color} />
                  <span className="n">{x.suppressed ? '—' : `${num(x.count!)}人`}</span>
                </li>
              ))}
              {(preview.patterns.length > 10 || preview.others) && (
                <li className="muted">ほか {num(preview.patternCount - Math.min(10, preview.patterns.length))}パターン</li>
              )}
              {preview.patternCount === 0 && <li className="muted">数える選考を選んでください</li>}
            </ol>
          </div>
        </div>
        <div className="flow-panel-foot">
          {p.canEdit ? (
            <>
              <button className="flow-link" disabled={saving} onClick={() => save(null)}>
                初めの設定に戻す
              </button>
              <span className="flow-spacer" />
              <button className="flow-btn ghost" onClick={p.onClose}>
                やめる
              </button>
              <button className="flow-btn" disabled={saving || !changed || s.counted.length === 0} onClick={() => save(s)}>
                {saving ? '保存中…' : 'この数え方で保存'}
              </button>
            </>
          ) : (
            <span className="flow-note">数え方を変えられるのは、自社担当・編集者です。チェックを変えてパターンの数を試すことはできません。</span>
          )}
        </div>
      </div>
    </div>
  );
}
