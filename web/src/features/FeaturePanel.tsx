import { useEffect, useState } from 'react';
import { apiSend, type FeatureCatalog, type Features } from '../api';
import '../flow/flow.css';
import './features.css';

/**
 * BIの型：ATSデータだけの基本の型に、機能の範囲（KPI比較 → 予算管理）とオプション（偏差値）を足していく。
 * 会社ごとに、自社担当・編集者がここで切り替える。保存するとすぐタブが増減する。
 */

export function featureSummary(f: Features, catalog: FeatureCatalog): string {
  const idx = catalog.ranges.findIndex((r) => r.key === f.range);
  const range = catalog.ranges
    .slice(0, idx + 1)
    .map((r) => r.short)
    .join('＋');
  const opts = f.options.map((o) => catalog.options.find((x) => x.key === o)?.label.replace(/^外部データ：/, '') ?? o);
  return opts.length ? `${range}｜${opts.join('・')}` : range;
}

export function FeatureBadge(p: { features: Features; catalog: FeatureCatalog; onClick?: () => void; tone?: 'dark' | 'light' | 'side' }) {
  const text = featureSummary(p.features, p.catalog);
  if (p.tone === 'side') {
    // 左メニュー用：範囲は3段の目盛り、オプションは小さな札で見せる
    const idx = p.catalog.ranges.findIndex((r) => r.key === p.features.range);
    const opts = p.features.options.map((o) => p.catalog.options.find((x) => x.key === o)?.label.replace(/^外部データ：/, '') ?? o);
    const body = (
      <>
        <span className="feat-side-head">
          <span>使っている機能</span>
          {p.onClick && <span className="feat-side-edit">変更</span>}
        </span>
        <span className="feat-steps">
          {p.catalog.ranges.map((r, i) => (
            <span key={r.key} className={`feat-step${i <= idx ? ' on' : ''}`}>
              <span className="feat-step-bar" />
              {r.short}
            </span>
          ))}
        </span>
        {opts.length > 0 && (
          <span className="feat-side-opts">
            {opts.map((o) => (
              <span key={o} className="feat-side-opt">
                ＋{o}
              </span>
            ))}
          </span>
        )}
      </>
    );
    return p.onClick ? (
      <button className="feat-side" onClick={p.onClick} title={`機能の範囲を変える（今：${text}）`}>
        {body}
      </button>
    ) : (
      <span className="feat-side static" title={text}>
        {body}
      </span>
    );
  }
  return p.onClick ? (
    <button className={`feat-badge ${p.tone ?? 'dark'}`} onClick={p.onClick} title="機能の範囲を変える">
      <span className="feat-badge-lab">機能</span>
      {text}
      <span aria-hidden="true">▾</span>
    </button>
  ) : (
    <span className={`feat-badge ${p.tone ?? 'dark'} static`}>
      <span className="feat-badge-lab">機能</span>
      {text}
    </span>
  );
}

export default function FeaturePanel(p: {
  clientId: string;
  clientName: string;
  features: Features;
  catalog: FeatureCatalog;
  /** この画面でまだ用意していない範囲（新卒の KPI比較・予算管理など） */
  unavailable?: string[];
  /** 設定に対して出るタブの名前 */
  tabsFor: (f: Features) => string[];
  onClose: () => void;
  onSaved: (f: Features) => void;
}) {
  const [f, setF] = useState<Features>(p.features);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const idx = p.catalog.ranges.findIndex((r) => r.key === f.range);
  const changed = JSON.stringify(f) !== JSON.stringify(p.features);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  const before = new Set(p.tabsFor(p.features));
  const after = p.tabsFor(f);
  const removed = [...before].filter((t) => !after.includes(t));

  async function save() {
    setBusy(true);
    setError('');
    try {
      await apiSend('POST', '/api/settings', { client: p.clientId, section: 'features', value: f });
      p.onSaved(f);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flow">
      <div className="flow-modal" role="dialog" aria-modal="true" aria-label="機能の範囲" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
        <div className="flow-panel feat-panel">
          <div className="flow-panel-head">
            <div>
              <h2>{p.clientName}のBIの機能</h2>
              <p className="flow-note">ATSのデータだけで動く基本の型に、機能を足していきます。保存するとすぐタブが増減します（取り込み直しは要りません）。</p>
            </div>
            <button className="flow-x" onClick={p.onClose} aria-label="閉じる">
              ×
            </button>
          </div>
          <div className="plan-body">
            <section>
              <h3>機能の範囲</h3>
              <ol className="feat-steps">
                {p.catalog.ranges.map((r, i) => {
                  const off = p.unavailable?.includes(r.key);
                  return (
                    <li key={r.key} className={`${i <= idx ? 'on' : ''}${i === idx ? ' current' : ''}${off ? ' off' : ''}`}>
                      <button disabled={off} aria-pressed={i === idx} onClick={() => setF({ ...f, range: r.key })}>
                        <span className="feat-num">{i + 1}</span>
                        <b>{r.label}</b>
                        <small>{off ? 'この画面ではまだ準備中' : r.note}</small>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <p className="flow-note">右の範囲を選ぶと、それより左の機能もすべて使えます。</p>
            </section>
            <section>
              <h3>オプション：外部データ</h3>
              <div className="feat-side-opts">
                {p.catalog.options.map((o) => {
                  const on = f.options.includes(o.key);
                  return (
                    <label key={o.key} className={`feat-opt${on ? ' on' : ''}`}>
                      <input type="checkbox" checked={on} onChange={() => setF({ ...f, options: on ? f.options.filter((x) => x !== o.key) : [...f.options, o.key] })} />
                      <span>
                        <b>{o.label}</b>
                        <small>{o.note}</small>
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
            <section>
              <h3>この設定で出るタブ</h3>
              <div className="feat-tabs">
                {after.map((t) => (
                  <span key={t} className={before.has(t) ? '' : 'new'}>
                    {t}
                    {!before.has(t) && <em>増える</em>}
                  </span>
                ))}
                {removed.map((t) => (
                  <span key={t} className="gone">
                    {t}
                    <em>消える</em>
                  </span>
                ))}
              </div>
              {removed.length > 0 && <p className="flow-note">消えるタブの数字や入力済みの目標・予算は消えません。範囲を戻せば、また見られます。</p>}
            </section>
          </div>
          <div className="flow-panel-foot">
            {error && (
              <span className="plan-error" role="alert">
                {error}
              </span>
            )}
            <span className="flow-spacer" />
            <button className="flow-btn ghost" onClick={p.onClose}>
              やめる
            </button>
            <button className="flow-btn" disabled={busy || !changed} onClick={save}>
              {busy ? '保存中…' : 'この機能で保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
