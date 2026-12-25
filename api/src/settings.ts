/**
 * 会社ごとの設定（BIの画面から保存するもの）：目標（段階2）・予算（段階3）・選考フローの数え方。
 * 候補者データとは別に、実データと同じ置き場（本番は KV の settings-<会社ID>.json）に保存する。GitHub には入れない。
 * 設定を変えても取り込み直しは要らない（数字は表示するときに計算する）。
 */
import type { Viewer } from './core.js';
import type { DataSource } from './data-core.js';
import { checkFeatures, type Features } from './features.js';
import { checkFlowSettings, type FlowSettings } from './flow.js';
import type { RoleRule } from './metrics.js';
import type { MidBudget, MidTarget } from './midcareer.js';

export interface ClientSettings {
  /** 年度（"2026" など）ごとの目標 */
  targets?: Record<string, MidTarget>;
  /** 年度ごとの予算と費用 */
  budget?: Record<string, MidBudget>;
  flow?: FlowSettings;
  /** 使う機能の範囲（ATSデータのみ／＋KPI比較／＋予算管理）とオプション（偏差値など） */
  features?: Features;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SettingsStore {
  /** 会社ごとの設定をまとめて読む */
  /** fresh：覚えておいた内容を使わず、置き場から読み直す（保存の直前に使う） */
  all(clientIds: string[], fresh?: boolean): Promise<Record<string, ClientSettings>>;
  save(clientId: string, s: ClientSettings): Promise<void>;
}

export function memorySettingsStore(initial: Record<string, ClientSettings> = {}): SettingsStore {
  const map: Record<string, ClientSettings> = { ...initial };
  return {
    all: async (ids) => Object.fromEntries(ids.filter((id) => map[id]).map((id) => [id, map[id]])),
    save: async (id, s) => void (map[id] = s),
  };
}

const FY = /^\d{4}$/;
const num = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const str = (v: unknown, max = 60) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** 目標の形を確かめる（人数は0〜9999、率は0〜100） */
export function checkTarget(v: unknown): MidTarget | string {
  const o = (v ?? {}) as Record<string, unknown>;
  const byDept = (o.byDept ?? {}) as Record<string, unknown>;
  if (typeof byDept !== 'object' || Array.isArray(byDept)) return '目標の形が正しくありません';
  const entries = Object.entries(byDept);
  if (entries.length > 100) return '事業部が多すぎます（100まで）';
  for (const [k, n] of entries) if (!str(k) || !num(n, 9999)) return `事業部「${k}」の目標人数が正しくありません`;
  const rates = (o.stageRates ?? {}) as Record<string, unknown>;
  for (const [k, n] of Object.entries(rates)) if (!/^[A-Za-z0-9]{1,30}$/.test(k) || !num(n, 100)) return `段階「${k}」の目標通過率は0〜100で入れてください`;
  return {
    byDept: Object.fromEntries(entries.map(([k, n]) => [k.trim(), Math.round(n as number)])),
    stageRates: Object.fromEntries(Object.entries(rates).filter(([, n]) => (n as number) > 0).map(([k, n]) => [k, Math.round((n as number) * 10) / 10])),
  };
}

/** 予算の形を確かめる（金額は万円、0〜1,000,000） */
export function checkBudget(v: unknown): MidBudget | string {
  const o = (v ?? {}) as Record<string, unknown>;
  if (!num(o.total, 1_000_000) || (o.total as number) <= 0) return '全体予算を入れてください（万円）';
  const media = Array.isArray(o.media) ? o.media : null;
  const others = Array.isArray(o.others) ? o.others : [];
  const units = Array.isArray(o.units) ? o.units : [];
  if (!media || media.length === 0) return '媒体の費用を1つ以上入れてください';
  if (media.length > 200 || others.length > 100 || units.length > 20) return '予算の形が正しくありません';
  for (const m of media as Record<string, unknown>[]) if (!str(m.cat) || !str(m.name, 120) || !num(m.cost, 1_000_000)) return '媒体の費用は、大項目・媒体名・費用（万円）をすべて入れてください';
  for (const x of others as Record<string, unknown>[]) if (!str(x.label) || !num(x.cost, 1_000_000) || !str(x.link, 120)) return '媒体以外の費用は、費目・費用・紐付け先を入れてください';
  for (const u of units as Record<string, unknown>[])
    if (!/^[A-Za-z0-9]{1,30}$/.test(String(u.stage)) || !str(u.label) || (u.scope !== 'all' && u.scope !== 'media') || !(u.target === null || u.target === undefined || num(u.target, 1e9)))
      return '単価の設定が正しくありません';
  if (!['none', 'entries', 'cost'].includes(String(o.alloc))) return '「全体」の費用の配り方を選んでください';
  return {
    total: o.total as number,
    media: (media as Record<string, unknown>[]).map((m) => ({ cat: String(m.cat).trim(), name: String(m.name).trim(), cost: m.cost as number })),
    others: (others as Record<string, unknown>[]).map((x) => ({ label: String(x.label).trim(), cost: x.cost as number, link: String(x.link) })),
    alloc: o.alloc as MidBudget['alloc'],
    units: (units as Record<string, unknown>[]).map((u) => ({
      stage: String(u.stage),
      label: String(u.label).trim(),
      scope: u.scope as 'all' | 'media',
      target: typeof u.target === 'number' ? u.target : null,
      show: !!u.show,
    })),
  };
}

type Result = { status: number; body: unknown };
const deny = (error: string, status = 403): Result => ({ status, body: { error } });

/**
 * 設定の読み書き。
 * GET settings?client= … その会社の保存済みの設定（費用を見られない権限には予算を返さない）
 * POST settings {client, section: 'features'|'targets'|'budget'|'flow', fy?, value} … 設定を変える権限（自社担当・編集者）だけ。value が null なら消す
 */
export async function handleSettings(
  viewer: Viewer,
  role: RoleRule | undefined,
  clientId: string | null,
  method: string,
  body: unknown,
  store: SettingsStore,
  data: DataSource,
): Promise<Result> {
  if (!role) return deny('権限が設定されていません');
  if (!clientId || !data.clients()[clientId]) return deny('この会社のデータを見る権限がありません');
  // 変更するときは、置き場から読み直した最新の設定に重ねる（ほかの人が直した別の種類・年度を消さないため）
  const current = (await store.all([clientId], method !== 'GET'))[clientId] ?? {};
  const view = (s: ClientSettings) => ({
    status: 200,
    body: { settings: role.canSeeCost ? s : { ...s, budget: undefined }, canEdit: !!role.canEditSettings },
  });
  if (method === 'GET') return view(current);
  if (method !== 'POST') return deny('使えない操作です', 405);
  if (!role.canEditSettings) return deny('設定を変える権限がありません');
  const b = (body ?? {}) as Record<string, unknown>;
  const section = b.section;
  const next: ClientSettings = { ...current };
  if (section === 'features') {
    if (b.value === null) delete next.features;
    else {
      const f = checkFeatures(b.value);
      if (typeof f === 'string') return deny(f, 400);
      next.features = f;
    }
  } else if (section === 'flow') {
    if (b.value === null) delete next.flow;
    else {
      const f = checkFlowSettings(b.value);
      if (typeof f === 'string') return deny(f, 400);
      next.flow = f;
    }
  } else if (section === 'targets' || section === 'budget') {
    const fy = typeof b.fy === 'string' ? b.fy : '';
    if (!FY.test(fy)) return deny('年度を指定してください', 400);
    if (section === 'budget' && !role.canSeeCost) return deny('予算を変える権限がありません');
    const map = { ...(next[section] ?? {}) } as Record<string, unknown>;
    if (b.value === null) delete map[fy];
    else {
      const v = section === 'targets' ? checkTarget(b.value) : checkBudget(b.value);
      if (typeof v === 'string') return deny(v, 400);
      map[fy] = v;
    }
    (next as Record<string, unknown>)[section] = map;
  } else return deny('変える設定の種類が正しくありません', 400);
  next.updatedAt = new Date().toISOString();
  next.updatedBy = viewer.email;
  await store.save(clientId, next);
  console.log(JSON.stringify({ type: 'settings_saved', by: viewer.email, clientId, section, fy: b.fy ?? null }));
  return view(next);
}
