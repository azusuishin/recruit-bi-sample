import { auth } from './firebase';

/**
 * 画面はAPIに「指標名と月」だけを送り、グラフ1つ分の数字を受け取る。
 * サーバー側の一時的な失敗（計算時間の上限・通信の切れ）のときだけ、少し待って1回やり直す。
 * 権限がない・入力が正しくないなど（400番台）はやり直さない。
 */
export async function api<T>(path: string): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('ログインしていません');
  for (let attempt = 0; ; attempt++) {
    const token = await user.getIdToken();
    let res: Response | null = null;
    let body: { error?: string } | null = null;
    try {
      res = await fetch(path, { headers: { authorization: `Bearer ${token}` } });
      body = await res.json().catch(() => null);
    } catch {
      res = null;
    }
    const temporary = !res || res.status >= 500 || body === null;
    if (res && res.ok && body !== null) return body as T;
    if (!temporary || attempt >= 1) throw new Error(body?.error ?? '読み込みに失敗しました');
    await new Promise((r) => setTimeout(r, 800));
  }
}

/** 閲覧者の追加・削除など、内容を変える操作 */
export async function apiSend<T>(method: 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('ログインしていません');
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? '保存に失敗しました');
  return data as T;
}

export interface Me {
  email: string;
  role: string;
  roleLabel: string;
  metrics: string[];
  canSeeCost: boolean;
  canManageUsers?: boolean;
  /** 目標・予算・選考フローの数え方を画面から変えられる */
  canEditSettings?: boolean;
  clients: { id: string; name: string; dashboard: 'monthly' | 'selection' | 'mid'; cohortLabel: string; months: string[]; features: Features }[];
  featureCatalog: FeatureCatalog;
}

/** BIの機能：範囲（ATSデータのみ → ＋KPI比較 → ＋予算管理）とオプション（偏差値など） */
export interface Features {
  range: string;
  options: string[];
}
export interface FeatureCatalog {
  ranges: { key: string; label: string; short: string; note: string }[];
  options: { key: string; label: string; note: string }[];
}

export interface Summary {
  month: string;
  applicants: number;
  applicantsDiff: number | null;
  offers: number;
  offersDiff: number | null;
  accepted: number;
  target: number;
  applyToAcceptDays: number;
  applyToAcceptDiff: number | null;
  worstStage: string | null;
  worstStageDiffPt: number | null;
}

export interface Funnel {
  month: string;
  stages: { name: string; count: number; passRate: number | null; diffPt: number | null }[];
  worstStage: string | null;
}

export interface Media {
  month: string;
  costVisible: boolean;
  minCellSize: number;
  rows: {
    name: string;
    applicants: number | null;
    hires: number | null;
    costManYen?: number;
    costPerHireManYen?: number;
    suppressed: boolean;
  }[];
}

export interface Leadtime {
  month: string;
  steps: { name: string; days: number; diffDays: number | null }[];
  applyToAcceptDays: number;
  applyToAcceptDiff: number | null;
}

/**
 * 画面から保存する設定（目標・予算・選考フローの数え方・機能の範囲）。
 * 設定の画面を開いたときに、その部分の版の番号を読んでおき、保存するときに一緒に送る。
 * その間にほかの人が同じ部分を保存していたら、サーバーは上書きせずに知らせる（409）。
 */
export type SettingsSection = 'features' | 'flow' | 'targets' | 'budget';

const revKey = (section: SettingsSection, fy?: string) => (section === 'targets' || section === 'budget' ? `${section}:${fy}` : section);

export async function settingsRev(clientId: string, section: SettingsSection, fy?: string): Promise<number | undefined> {
  try {
    const r = await api<{ settings: { revs?: Record<string, number> } }>(`/api/settings?client=${encodeURIComponent(clientId)}`);
    return r.settings.revs?.[revKey(section, fy)] ?? 0;
  } catch {
    return undefined; // 読めなかったときは、版の確かめをせずに保存する（ほかの部分を消さないことは、サーバーが守る）
  }
}

export async function saveSettings(clientId: string, section: SettingsSection, value: unknown, opts: { fy?: string; baseRev?: number } = {}) {
  return apiSend('POST', '/api/settings', { client: clientId, section, value, ...(opts.fy ? { fy: opts.fy } : {}), ...(opts.baseRev !== undefined ? { baseRev: opts.baseRev } : {}) });
}
