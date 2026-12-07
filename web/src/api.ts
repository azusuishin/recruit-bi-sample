import { auth } from './firebase';

/** 画面はAPIに「指標名と月」だけを送り、グラフ1つ分の数字を受け取る */
export async function api<T>(path: string): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('ログインしていません');
  const token = await user.getIdToken();
  const res = await fetch(path, { headers: { authorization: `Bearer ${token}` } });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? '読み込みに失敗しました');
  return body as T;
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
  clients: { id: string; name: string; dashboard: 'monthly' | 'selection'; cohortLabel: string; months: string[] }[];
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
