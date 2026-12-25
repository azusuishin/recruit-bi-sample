import { type ReactNode, useEffect, useState } from 'react';
import { saveSettings } from '../api';
import { useSettingsRev } from '../useSettingsRev';
import '../flow/flow.css';

/** 目標（段階2）と予算（段階3）を、BIの画面から直接入力する。保存先は会社の設定（取り込み直しは要らない） */

export interface PlanTarget {
  byDept: Record<string, number>;
  stageRates?: Record<string, number>;
}
export interface PlanBudget {
  total: number;
  media: { cat: string; name: string; cost: number }[];
  others: { label: string; cost: number; link: string }[];
  alloc: 'none' | 'entries' | 'cost';
  units: { stage: string; label: string; scope: 'all' | 'media'; target?: number | null; show: boolean }[];
}
export interface StageOption {
  key: string;
  label: string;
  from: string;
}

type Common = { clientId: string; fy: number; fyLabel: string; onClose: () => void; onSaved: () => void };

function Modal(p: { title: string; note: string; children: ReactNode; foot: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  return (
    <div className="flow">
      <div className="flow-modal" role="dialog" aria-modal="true" aria-label={p.title} onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
        <div className="flow-panel plan-panel">
          <div className="flow-panel-head">
            <div>
              <h2>{p.title}</h2>
              <p className="flow-note">{p.note}</p>
            </div>
            <button className="flow-x" onClick={p.onClose} aria-label="閉じる">
              ×
            </button>
          </div>
          <div className="plan-body">{p.children}</div>
          <div className="flow-panel-foot">{p.foot}</div>
        </div>
      </div>
    </div>
  );
}

const toNum = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(/[,，]/g, '')));

async function save(clientId: string, section: 'targets' | 'budget', fy: number, value: unknown, baseRev: number | undefined) {
  await saveSettings(clientId, section, value, { fy: String(fy), baseRev });
}

function Foot(p: { busy: boolean; error: string; canDelete: boolean; onDelete: () => void; onClose: () => void; onSave: () => void; saveLabel: string }) {
  return (
    <>
      {p.canDelete && (
        <button className="flow-link" disabled={p.busy} onClick={p.onDelete}>
          この年度の設定を消す
        </button>
      )}
      {p.error && (
        <span className="plan-error" role="alert">
          {p.error}
        </span>
      )}
      <span className="flow-spacer" />
      <button className="flow-btn ghost" onClick={p.onClose}>
        やめる
      </button>
      <button className="flow-btn" disabled={p.busy} onClick={p.onSave}>
        {p.busy ? '保存中…' : p.saveLabel}
      </button>
    </>
  );
}

/* ---------- 目標 ---------- */
export function TargetEditor(p: Common & { initial?: PlanTarget; depts: string[]; stages: StageOption[] }) {
  const start = Array.from(new Set([...Object.keys(p.initial?.byDept ?? {}), ...p.depts]));
  const [rows, setRows] = useState(start.map((dept) => ({ dept, n: p.initial?.byDept[dept] !== undefined ? String(p.initial.byDept[dept]) : '' })));
  const rev = useSettingsRev(p.clientId, 'targets', String(p.fy));
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(Object.entries(p.initial?.stageRates ?? {}).map(([k, v]) => [k, String(v)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const total = rows.reduce((n, r) => n + (Number.isFinite(toNum(r.n)) ? toNum(r.n) : 0), 0);

  async function onSave() {
    const byDept: Record<string, number> = {};
    for (const r of rows) {
      if (!r.dept.trim() || r.n.trim() === '') continue;
      const v = toNum(r.n);
      if (!Number.isFinite(v) || v < 0) return setError(`「${r.dept}」の目標人数は0以上の数で入れてください`);
      byDept[r.dept.trim()] = Math.round(v);
    }
    if (!Object.keys(byDept).length) return setError('目標人数を1つ以上入れてください');
    const stageRates: Record<string, number> = {};
    for (const [k, v] of Object.entries(rates)) {
      if (v.trim() === '') continue;
      const x = toNum(v);
      if (!Number.isFinite(x) || x <= 0 || x > 100) return setError('目標通過率は0より大きく100以下で入れてください');
      stageRates[k] = x;
    }
    await run(() => save(p.clientId, 'targets', p.fy, { byDept, stageRates }, rev.current));
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      p.onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`${p.fyLabel}の目標`}
      note="保存すると「目標との比較」がすぐ変わります。目標は事業部ごとの内定承諾の人数です。"
      onClose={p.onClose}
      foot={<Foot busy={busy} error={error} canDelete={!!p.initial} onDelete={() => run(() => save(p.clientId, 'targets', p.fy, null, rev.current))} onClose={p.onClose} onSave={onSave} saveLabel="目標を保存" />}
    >
      <div className="plan-grid">
        <section>
          <h3>事業部ごとの目標（内定承諾）</h3>
          <table className="plan-t">
            <thead>
              <tr>
                <th className="l">事業部</th>
                <th>目標人数</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="l">
                    <input value={r.dept} aria-label="事業部" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, dept: e.target.value } : x)))} />
                  </td>
                  <td>
                    <input className="num" inputMode="numeric" value={r.n} aria-label={`${r.dept}の目標人数`} placeholder="—" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, n: e.target.value } : x)))} />
                    <span className="unit">人</span>
                  </td>
                  <td>
                    <button className="plan-del" aria-label="この行を消す" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="l">
                  <button className="plan-add" onClick={() => setRows([...rows, { dept: '', n: '' }])}>
                    ＋ 事業部を追加
                  </button>
                </td>
                <td className="strong">
                  合計 {total.toLocaleString('ja-JP')}
                  <span className="unit">人</span>
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
          <p className="flow-note">空欄の事業部は目標なしとして扱います。</p>
        </section>
        <section>
          <h3>段階ごとの目標通過率（任意）</h3>
          <table className="plan-t">
            <thead>
              <tr>
                <th className="l">段階</th>
                <th className="l">どこから</th>
                <th>目標の通過率</th>
              </tr>
            </thead>
            <tbody>
              {p.stages
                .filter((s) => s.from)
                .map((s) => (
                  <tr key={s.key}>
                    <td className="l strong">{s.label}</td>
                    <td className="l muted">{s.from}から</td>
                    <td>
                      <input className="num" inputMode="decimal" value={rates[s.key] ?? ''} placeholder="—" aria-label={`${s.label}の目標通過率`} onChange={(e) => setRates({ ...rates, [s.key]: e.target.value })} />
                      <span className="unit">%</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="flow-note">入れると、内定承諾の目標から段階ごとの目標人数をさかのぼって出します。内定承諾から途切れずに入っている段階まで出ます。</p>
        </section>
      </div>
    </Modal>
  );
}

/* ---------- 予算 ---------- */
const CATS = ['人材紹介', '求人掲載', 'スカウト', 'リファラル', 'イベント', 'その他'];

export function BudgetEditor(p: Common & { initial?: PlanBudget; routes: string[]; stages: StageOption[] }) {
  const init = p.initial;
  const rev = useSettingsRev(p.clientId, 'budget', String(p.fy));
  const [total, setTotal] = useState(init ? String(init.total) : '');
  const [media, setMedia] = useState((init?.media ?? []).map((m) => ({ ...m, cost: String(m.cost) })));
  const [others, setOthers] = useState((init?.others ?? []).map((o) => ({ ...o, cost: String(o.cost) })));
  const [alloc, setAlloc] = useState<PlanBudget['alloc']>(init?.alloc ?? 'entries');
  const [units, setUnits] = useState(
    (init?.units ?? [
      { stage: 'entry', label: 'エントリー単価', scope: 'all' as const, target: null, show: true },
      { stage: 'offer', label: '内定単価', scope: 'all' as const, target: null, show: true },
      { stage: 'accept', label: '承諾単価', scope: 'all' as const, target: null, show: true },
    ]).map((u) => ({ ...u, target: u.target === null || u.target === undefined ? '' : String(u.target) })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mediaSum = media.reduce((n, m) => n + (Number.isFinite(toNum(m.cost)) ? toNum(m.cost) : 0), 0);
  const otherSum = others.reduce((n, m) => n + (Number.isFinite(toNum(m.cost)) ? toNum(m.cost) : 0), 0);
  const names = media.map((m) => m.name.trim()).filter(Boolean);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      p.onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function onSave() {
    const t = toNum(total);
    if (!Number.isFinite(t) || t <= 0) return setError('全体予算を入れてください（万円）');
    const m = media.filter((x) => x.name.trim() || x.cost.trim());
    for (const x of m) if (!x.name.trim() || !x.cat.trim() || !Number.isFinite(toNum(x.cost))) return setError('媒体の費用は、大項目・媒体名・費用をすべて入れてください');
    if (!m.length) return setError('媒体の費用を1つ以上入れてください');
    if (dupes.length) return setError(`同じ媒体名が2回あります：${dupes[0]}`);
    const o = others.filter((x) => x.label.trim() || x.cost.trim());
    for (const x of o) if (!x.label.trim() || !Number.isFinite(toNum(x.cost))) return setError('媒体以外の費用は、費目と費用を入れてください');
    const u = units.filter((x) => x.label.trim());
    for (const x of u) if (x.target.trim() && !Number.isFinite(toNum(x.target))) return setError('目標単価は数で入れてください（円）');
    await run(() =>
      save(p.clientId, 'budget', p.fy, {
        total: t,
        media: m.map((x) => ({ cat: x.cat.trim(), name: x.name.trim(), cost: toNum(x.cost) })),
        others: o.map((x) => ({ label: x.label.trim(), cost: toNum(x.cost), link: x.link || 'all' })),
        alloc,
        units: u.map((x) => ({ stage: x.stage, label: x.label.trim(), scope: x.scope, target: x.target.trim() ? toNum(x.target) : null, show: x.show })),
      }, rev.current),
    );
  }

  return (
    <Modal
      title={`${p.fyLabel}の予算と費用`}
      note="金額は万円で入れます（単価の目標だけ円）。保存すると「予算」の画面がすぐ変わります。"
      onClose={p.onClose}
      foot={<Foot busy={busy} error={error} canDelete={!!init} onDelete={() => run(() => save(p.clientId, 'budget', p.fy, null, rev.current))} onClose={p.onClose} onSave={onSave} saveLabel="予算を保存" />}
    >
      <datalist id="plan-routes">
        {p.routes.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <datalist id="plan-cats">
        {CATS.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="plan-total">
        <label>
          <span className="flow-lab">全体予算</span>
          <span>
            <input className="num big" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} aria-label="全体予算（万円）" />
            <span className="unit">万円</span>
          </span>
        </label>
        <div className="plan-sum">
          媒体費 {mediaSum.toLocaleString('ja-JP')}万円 ＋ 媒体以外 {otherSum.toLocaleString('ja-JP')}万円 ＝ <b>{(mediaSum + otherSum).toLocaleString('ja-JP')}万円</b>
          {Number.isFinite(toNum(total)) && toNum(total) > 0 && <>（予算の {Math.round(((mediaSum + otherSum) / toNum(total)) * 1000) / 10}%）</>}
        </div>
      </div>

      <section>
        <h3>媒体ごとの費用</h3>
        <p className="flow-note">媒体名は、データの「経路」と同じ名前にすると、その経路から来た人数で単価を出します（候補が出ます）。</p>
        <table className="plan-t">
          <thead>
            <tr>
              <th className="l">大項目</th>
              <th className="l">媒体名（経路）</th>
              <th>費用</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {media.map((m, i) => (
              <tr key={i}>
                <td className="l">
                  <input list="plan-cats" value={m.cat} aria-label="大項目" onChange={(e) => setMedia(media.map((x, j) => (j === i ? { ...x, cat: e.target.value } : x)))} />
                </td>
                <td className="l">
                  <input list="plan-routes" className={dupes.includes(m.name.trim()) ? 'bad' : ''} value={m.name} aria-label="媒体名" onChange={(e) => setMedia(media.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  {m.name.trim() && !p.routes.includes(m.name.trim()) && <small className="plan-warn">データの経路に無い名前です</small>}
                </td>
                <td>
                  <input className="num" inputMode="decimal" value={m.cost} aria-label="費用（万円）" onChange={(e) => setMedia(media.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)))} />
                  <span className="unit">万円</span>
                </td>
                <td>
                  <button className="plan-del" aria-label="この媒体を消す" onClick={() => setMedia(media.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="plan-add" onClick={() => setMedia([...media, { cat: media[media.length - 1]?.cat ?? '', name: '', cost: '' }])}>
          ＋ 媒体を追加
        </button>
      </section>

      <section>
        <h3>媒体以外の費用（任意）</h3>
        <p className="flow-note">採用代行（RPO）・人事の人件費・派遣など。媒体に関係なくかかるものは「全体」、特定の媒体にかかるものはその媒体に紐付けます。</p>
        <table className="plan-t">
          <thead>
            <tr>
              <th className="l">費目</th>
              <th>費用</th>
              <th className="l">紐付け先</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {others.map((o, i) => (
              <tr key={i}>
                <td className="l">
                  <input value={o.label} aria-label="費目" onChange={(e) => setOthers(others.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                </td>
                <td>
                  <input className="num" inputMode="decimal" value={o.cost} aria-label="費用（万円）" onChange={(e) => setOthers(others.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)))} />
                  <span className="unit">万円</span>
                </td>
                <td className="l">
                  <select value={o.link} aria-label="紐付け先" onChange={(e) => setOthers(others.map((x, j) => (j === i ? { ...x, link: e.target.value } : x)))}>
                    <option value="all">全体（すべての媒体）</option>
                    {names.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button className="plan-del" aria-label="この費用を消す" onClick={() => setOthers(others.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="plan-add" onClick={() => setOthers([...others, { label: '', cost: '', link: 'all' }])}>
          ＋ 費用を追加
        </button>
        <fieldset className="plan-alloc">
          <legend className="flow-lab">「全体」に紐付けた費用を、媒体別の単価にどう入れるか</legend>
          {(
            [
              ['none', '媒体別には入れない（全体の行にだけ入れる）'],
              ['entries', 'エントリー数の割合で各媒体に配る'],
              ['cost', '媒体費の割合で各媒体に配る'],
            ] as const
          ).map(([k, l]) => (
            <label key={k}>
              <input type="radio" name="alloc" checked={alloc === k} onChange={() => setAlloc(k)} />
              {l}
            </label>
          ))}
        </fieldset>
      </section>

      <section>
        <h3>表示する単価</h3>
        <p className="flow-note">単価は「費用 ÷ その段階まで進んだ人数」。目標単価を入れると、超えた単価が朱色になります。</p>
        <table className="plan-t">
          <thead>
            <tr>
              <th className="l">段階</th>
              <th className="l">表示名</th>
              <th className="l">割る費用</th>
              <th>目標単価</th>
              <th>最初から表示</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {units.map((u, i) => {
              const set = (patch: Partial<(typeof units)[number]>) => setUnits(units.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <tr key={i}>
                  <td className="l">
                    <select value={u.stage} aria-label="段階" onChange={(e) => set({ stage: e.target.value })}>
                      {p.stages.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="l">
                    <input value={u.label} aria-label="表示名" onChange={(e) => set({ label: e.target.value })} />
                  </td>
                  <td className="l">
                    <select value={u.scope} aria-label="割る費用" onChange={(e) => set({ scope: e.target.value as 'all' | 'media' })}>
                      <option value="all">すべての費用</option>
                      <option value="media">媒体費だけ</option>
                    </select>
                  </td>
                  <td>
                    <input className="num" inputMode="numeric" value={u.target} placeholder="—" aria-label="目標単価（円）" onChange={(e) => set({ target: e.target.value })} />
                    <span className="unit">円</span>
                  </td>
                  <td className="c">
                    <input type="checkbox" checked={u.show} aria-label="最初から表示" onChange={(e) => set({ show: e.target.checked })} />
                  </td>
                  <td>
                    <button className="plan-del" aria-label="この単価を消す" onClick={() => setUnits(units.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button className="plan-add" onClick={() => setUnits([...units, { stage: p.stages[1]?.key ?? 'entry', label: '', scope: 'all', target: '', show: false }])}>
          ＋ 単価を追加
        </button>
      </section>
    </Modal>
  );
}
