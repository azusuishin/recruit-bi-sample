/**
 * BIの「型」：ATSのデータだけで動く基本の型を土台に、会社ごとに機能を足していく。
 *
 *   機能の範囲（順に広がる）：ATSデータのみ → ＋KPI比較（目標） → ＋予算管理
 *   オプション（範囲とは別に足せる）：外部データ（偏差値）
 *
 * どこまで使うかは会社ごとに決める。初めの値は clients.json の features、画面（自社担当・編集者）から変えたものは
 * 会社の設定（settings-<会社ID>.json）に保存し、そちらを優先する。取り込み直しも公開し直しも要らない。
 * 範囲の外の指標は、権限があってもAPIが返さない。
 */

export const RANGES = [
  { key: 'ats', label: 'ATSデータのみ', short: '基本', note: '選考状況・歩留まり・時期別・セグメント別' },
  { key: 'kpi', label: '＋KPI比較', short: 'KPI比較', note: '目標に対する進捗・達成率・見込み（目標人数の入力が必要）' },
  { key: 'budget', label: '＋予算管理', short: '予算管理', note: '費用の内訳・消化率・段階ごとの単価（予算と費用の入力が必要）' },
] as const;
export type Range = (typeof RANGES)[number]['key'];

export const OPTIONS = [{ key: 'deviation', label: '外部データ：偏差値', note: '学校名で偏差値・大学群を結び、学歴の軸で歩留まりを見る（偏差値表の取り込みが必要）' }] as const;
export type OptionKey = (typeof OPTIONS)[number]['key'];

export interface Features {
  range: Range;
  options: OptionKey[];
}

export const BASE_FEATURES: Features = { range: 'ats', options: [] };

const rangeIndex = (r: Range) => RANGES.findIndex((x) => x.key === r);

/** 指標ごとに必要な機能。ここに無い指標は基本の型（ATSデータのみ）で使える */
export const METRIC_NEEDS: Record<string, { range?: Range; option?: OptionKey }> = {
  midTarget: { range: 'kpi' },
  midBudget: { range: 'budget' },
  midEducation: { option: 'deviation' },
  studentBands: { option: 'deviation' },
};

export function allows(f: Features, metric: string): boolean {
  const need = METRIC_NEEDS[metric];
  if (!need) return true;
  if (need.range && rangeIndex(f.range) < rangeIndex(need.range)) return false;
  if (need.option && !f.options.includes(need.option)) return false;
  return true;
}

export const hasOption = (f: Features, o: OptionKey) => f.options.includes(o);

/**
 * 新卒の選考状況の画面で、機能の設定が無いときの型。
 * この設定ができる前から公開している会社（ゼネテック様）の「学生別分析」と偏差値の絞り込みが、消えないようにする
 */
export const SELECTION_BASE_FEATURES: Features = { range: 'ats', options: ['deviation'] };

/** 会社の機能：画面で保存したもの → clients.json の features → 基本の型（新卒の画面は偏差値つき） */
export function featuresOf(info: { features?: unknown; dashboard?: string } | undefined, saved?: unknown): Features {
  for (const v of [saved, info?.features]) {
    const f = checkFeatures(v);
    if (typeof f !== 'string') return f;
  }
  return info?.dashboard === 'selection' ? SELECTION_BASE_FEATURES : BASE_FEATURES;
}

export function checkFeatures(v: unknown): Features | string {
  if (!v || typeof v !== 'object') return '機能の設定がありません';
  const o = v as Record<string, unknown>;
  if (!RANGES.some((r) => r.key === o.range)) return '機能の範囲が正しくありません';
  const opts = Array.isArray(o.options) ? o.options : [];
  if (!opts.every((x) => OPTIONS.some((op) => op.key === x))) return 'オプションの指定が正しくありません';
  return { range: o.range as Range, options: [...new Set(opts as OptionKey[])] };
}

/** 画面に出す説明（どの範囲・オプションが選べるか） */
export const FEATURE_CATALOG = { ranges: RANGES, options: OPTIONS };
