/**
 * ジョブカン採用管理の候補者CSV（1行＝1人×1求人、選考ステップ1〜20が横に並ぶ形）を、
 * 中途採用BIの共通の形（MidCandidate）に変える。
 * - 氏名・連絡先・住所・職歴・自己PR・コメント本文などは読まない（個人情報を持たない）
 * - 氏名は「テスト」用アカウントの判定にだけ使い、残さない
 * - 段階の名前（「★１次面接」など）の全角・半角や★の有無の揺れは、ここで吸収する
 */
import type { MidCandidate, MidStep, StepKey } from '../../src/midcareer.js';
import { isTestAccount } from './test-accounts.js';

export interface JobcanRules {
  /** 求人名にこの言葉が入っていれば、中途ではない（新卒・インターン）として除く */
  excludeJobWords: string[];
  /** 選考ステップの名前 → BIの段階。名前は全角・半角をそろえ、★と空白を外して比べる */
  steps: Record<Exclude<StepKey, 'accept'>, string[]>;
  /** ステップのステータス・結果の言葉 → 通過／不通過／辞退 */
  results: { pass: string[]; fail: string[]; decline: string[] };
  /** 内定承諾とみなす「内定 状態」「オファー状態」「現在のステップ」の値 */
  acceptWords: string[];
  /** 内定辞退とみなす値 */
  offerDeclineWords: string[];
}

export const DEFAULT_RULES: JobcanRules = {
  excludeJobWords: ['卒』', 'インターン』'],
  steps: {
    doc: ['書類選考'],
    first: ['1次面接'],
    second: ['2次面接'],
    final: ['最終面接'],
    offer: ['内定'],
  },
  results: { pass: ['通過', '合格'], fail: ['不通過', '不合格', '見送り'], decline: ['辞退'] },
  acceptWords: ['内定承諾後', '内定承諾', '承諾'],
  offerDeclineWords: ['内定辞退', '辞退'],
};

/** 選考フローのパターンに使う名前（段階に当てはめたステップ） */
const FLOW_LABEL: Record<Exclude<StepKey, 'accept' | 'offer'>, string> = { doc: '書類選考', first: '1次面接', second: '2次面接', final: '最終面接' };

/** 比べるための形：全角・半角をそろえ、★・空白を外す */
export const normStep = (s: string) => s.normalize('NFKC').replace(/[★☆\s]/g, '');

/** 「2026/04/10 15:09」などを「2026-04-10」に */
export function toDate(v: string | undefined): string {
  const m = (v ?? '').match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/** 経路名から、経路（会社名）と紹介会社の担当者を分ける。例：「株式会社〇〇(山田)」→ 〇〇／山田 */
export function splitRoute(raw: string): { route: string; agent: string } {
  const s = raw.normalize('NFKC').replace(/株式会社/g, '').replace(/\)/g, '').trim();
  const [route, ...rest] = s.split('(');
  return { route: route.trim() || '不明', agent: rest.join('(').trim() };
}

/** 求人名の【】の中を事業部にする */
export const deptOf = (job: string) => job.match(/【([^】]+)】/)?.[1] ?? '（事業部なし）';

export interface Masters {
  /** 求人ID → 求人カテゴリ */
  jobCategory: Map<string, string>;
  /** 経路（会社名）→ 経路の種類 */
  routeType: Map<string, string>;
  /** 新卒として除く求人名（手で足す一覧） */
  excludeJobs: Set<string>;
}

export interface ConvertResult {
  candidates: MidCandidate[];
  skipped: { notMid: number; test: number; noDate: number };
  unknownSteps: Map<string, number>;
  noCategory: number;
  noRouteType: number;
}

/**
 * 見出し行と本文から変換する。files は古い順に並べる（同じ候補者・求人は後のファイルを使う）。
 */
export function convertJobcan(files: string[][][], masters: Masters, rules: JobcanRules = DEFAULT_RULES): ConvertResult {
  const byKey = new Map<string, MidCandidate>();
  const skipped = { notMid: 0, test: 0, noDate: 0 };
  const unknownSteps = new Map<string, number>();
  const stepOf = new Map<string, Exclude<StepKey, 'accept'>>();
  for (const [k, names] of Object.entries(rules.steps)) for (const n of names) stepOf.set(normStep(n), k as Exclude<StepKey, 'accept'>);
  const resultOf = (v: string): MidStep['r'] => {
    const s = v.trim();
    if (!s) return undefined;
    if (rules.results.decline.some((w) => s.includes(w))) return 'decline';
    if (rules.results.fail.some((w) => s.includes(w))) return 'fail';
    if (rules.results.pass.some((w) => s === w || s.startsWith(w))) return 'pass';
    return undefined;
  };

  for (const rows of files) {
    const header = rows[0]?.map((h) => h.trim()) ?? [];
    const col = (name: string) => header.indexOf(name);
    const need = ['候補者ID', '管理用求人名', '応募日時', '経路名'];
    const missing = need.filter((n) => col(n) < 0);
    if (missing.length) throw new Error(`ジョブカンのCSVに必要な列がありません：${missing.join('、')}`);
    const C = {
      id: col('候補者ID'),
      name: col('氏名'),
      kana: col('氏名（かな）'),
      jobId: col('求人ID'),
      job: col('管理用求人名'),
      reg: col('登録日時'),
      entry: col('応募日時'),
      route: col('経路名'),
      owner: col('採用担当者1 名前'),
      school: col('最終学歴 学校名'),
      current: col('現在のステップ'),
      offerFlag: col('内定フラグ'),
      offerState: col('内定 状態'),
      offerDate: col('内定日時'),
      offerFixed: col('内定 結果確定日時'),
      offerNotified: col('内定 結果連絡日時'),
      offerStatus: col('オファー状態'),
    };
    const stepCols: { name: number; start: number; by: number; result: number; final: number; notified: number; status: number }[] = [];
    for (let i = 1; i <= 20; i++) {
      const p = `選考ステップ${i} `;
      const name = col(`${p}ステップ名`);
      if (name < 0) continue;
      stepCols.push({
        name,
        start: col(`${p}日時(開始)`),
        by: col(`${p}選考担当者 名前`),
        result: col(`${p}選考担当の結果`),
        final: col(`${p}最終結果`),
        notified: col(`${p}結果連絡日時`),
        status: col(`${p}ステータス`),
      });
    }
    const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

    for (const r of rows.slice(1)) {
      if (!r.some((v) => v.trim())) continue;
      const job = get(r, C.job);
      if (rules.excludeJobWords.some((w) => job.includes(w)) || masters.excludeJobs.has(job)) {
        skipped.notMid++;
        continue;
      }
      if (isTestAccount([get(r, C.name), get(r, C.kana)])) {
        skipped.test++;
        continue;
      }
      const entry = toDate(get(r, C.entry));
      const reg = toDate(get(r, C.reg)) || entry;
      if (!reg) {
        skipped.noDate++;
        continue;
      }
      const { route, agent } = splitRoute(get(r, C.route));
      const jobId = get(r, C.jobId);
      const steps: MidCandidate['steps'] = {};
      const flow: string[] = [];
      let declined = false;
      let failed = false;
      for (const sc of stepCols) {
        const rawName = get(r, sc.name);
        if (!rawName) continue;
        const key = stepOf.get(normStep(rawName));
        if (!key) {
          const n = normStep(rawName);
          if (n !== '情報登録' && n !== 'エントリー') {
            unknownSteps.set(rawName, (unknownSteps.get(rawName) ?? 0) + 1);
            flow.push(n); // カジュアル面談・適性検査など：段階には入れないが、選考フローのパターンには使う
          }
          continue;
        }
        if (key !== 'offer') flow.push(FLOW_LABEL[key]);
        if (steps[key]) continue; // 同じ段階が2回あれば最初のもの（最終面接② などは別の名前で来る）
        const res = resultOf(get(r, sc.status)) ?? resultOf(get(r, sc.final)) ?? resultOf(get(r, sc.result));
        const d = toDate(get(r, sc.start)) || toDate(get(r, sc.notified)) || entry || reg;
        const s: MidStep = { d };
        if (res) s.r = res;
        const n = toDate(get(r, sc.notified));
        if (n) s.n = n;
        const by = get(r, sc.by);
        if (by && key !== 'doc' && key !== 'offer') s.by = by;
        steps[key] = s;
        if (res === 'decline') declined = true;
        if (res === 'fail') failed = true;
      }
      // 内定：ステップに無くても、内定フラグ・内定日時があれば内定とする
      const offerDate = toDate(get(r, C.offerDate));
      if (!steps.offer && (offerDate || ['1', 'TRUE', 'あり', '○'].includes(get(r, C.offerFlag).toUpperCase()))) {
        steps.offer = { d: offerDate || toDate(get(r, C.offerFixed)) || entry || reg };
      }
      const offerWords = [get(r, C.offerState), get(r, C.offerStatus), get(r, C.current)];
      const accepted = !!steps.offer && offerWords.some((w) => rules.acceptWords.includes(w));
      const offerDeclined = !!steps.offer && !accepted && offerWords.some((w) => rules.offerDeclineWords.some((x) => w.includes(x)));
      if (accepted) steps.accept = { d: toDate(get(r, C.offerNotified)) || toDate(get(r, C.offerFixed)) || steps.offer!.d };
      const state = accepted ? '内定承諾' : offerDeclined ? '内定辞退' : declined ? '辞退' : failed ? '見送り' : '選考中';

      const c: MidCandidate = {
        id: get(r, C.id),
        reg,
        ...(entry ? { entry } : {}),
        dept: deptOf(job),
        job: job || '（求人名なし）',
        cat: masters.jobCategory.get(jobId) || 'カテゴリ未設定',
        routeType: masters.routeType.get(route) || '不明',
        route,
        ...(agent ? { agent } : {}),
        ...(get(r, C.owner) ? { owner: get(r, C.owner) } : {}),
        ...(get(r, C.school) ? { school: get(r, C.school).normalize('NFKC') } : {}),
        state,
        ...(get(r, C.current) ? { current: get(r, C.current) } : {}),
        steps,
        flow,
      };
      byKey.set(`${c.id}\u0000${jobId || job}`, c);
    }
  }
  const candidates = [...byKey.values()];
  return {
    candidates,
    skipped,
    unknownSteps,
    noCategory: candidates.filter((c) => c.cat === 'カテゴリ未設定').length,
    noRouteType: candidates.filter((c) => c.routeType === '不明').length,
  };
}
