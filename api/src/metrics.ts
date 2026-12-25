import type { ClientData, ClientInfo } from './data-core.js';

/**
 * 指標の計算。計算式は docs/kpi-rules.md の基本ルールに沿う。
 * 会社ごとに計算式を変えるときは、合意シートで合意してからここ（または会社別の関数）を直す。
 * 返すのは「グラフ1つ分」の数字だけ。生データや他の月の一覧は返さない。
 */

export interface RoleRule {
  label: string;
  metrics: string[];
  canSeeCost: boolean;
  allClients?: boolean;
  /** 画面から閲覧者・編集者を追加・削除できる */
  canManageUsers?: boolean;
  /** 画面から会社の設定（目標・予算・選考フローの数え方）を変えられる */
  canEditSettings?: boolean;
}

export interface MetricContext {
  client: ClientData;
  info: ClientInfo;
  month: string;
  role: RoleRule;
  minCellSize: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const prevMonthOf = (client: ClientData, month: string) => {
  const keys = Object.keys(client.months).sort();
  const i = keys.indexOf(month);
  return i > 0 ? keys[i - 1] : undefined;
};

/** 段階の通過率：次の段階に進んだ人数 ÷ その段階に来た人数 */
function passRates(funnel: number[]) {
  return funnel.map((n, i) => (i === 0 || funnel[i - 1] === 0 ? null : round1((n / funnel[i - 1]) * 100)));
}

export function funnel(ctx: MetricContext) {
  const cur = ctx.client.months[ctx.month];
  const prevKey = prevMonthOf(ctx.client, ctx.month);
  const prev = prevKey ? ctx.client.months[prevKey] : undefined;
  const rates = passRates(cur.funnel);
  const prevRates = prev ? passRates(prev.funnel) : [];
  let worst = -1;
  let worstDiff = 0;
  const stages = ctx.client.stages.map((name, i) => {
    const r = rates[i];
    const pr = prevRates[i] ?? null;
    const diff = r !== null && pr !== null ? round1(r - pr) : null;
    if (diff !== null && diff < worstDiff) {
      worstDiff = diff;
      worst = i;
    }
    return { name, count: cur.funnel[i], passRate: r, diffPt: diff };
  });
  return { month: ctx.month, stages, worstStage: worst >= 0 ? stages[worst].name : null };
}

export function media(ctx: MetricContext) {
  const cur = ctx.client.months[ctx.month];
  const rows = cur.media.map((m) => {
    const small = m.applicants < ctx.minCellSize;
    return {
      name: m.name,
      // 少人数の区分は個人が推測されないよう数字を伏せる
      applicants: small ? null : m.applicants,
      hires: small ? null : m.hires,
      costManYen: ctx.role.canSeeCost && !small ? m.costManYen : undefined,
      costPerHireManYen:
        ctx.role.canSeeCost && !small && m.hires > 0 ? round1(m.costManYen / m.hires) : undefined,
      suppressed: small,
    };
  });
  return { month: ctx.month, rows, costVisible: ctx.role.canSeeCost, minCellSize: ctx.minCellSize };
}

export function leadtime(ctx: MetricContext) {
  const cur = ctx.client.months[ctx.month];
  const prevKey = prevMonthOf(ctx.client, ctx.month);
  const prev = prevKey ? ctx.client.months[prevKey] : undefined;
  const steps = cur.leadtime.map((s, i) => ({
    name: s.name,
    days: s.days,
    diffDays: prev?.leadtime[i] ? s.days - prev.leadtime[i].days : null,
  }));
  return {
    month: ctx.month,
    steps,
    applyToAcceptDays: cur.applyToAcceptDays,
    applyToAcceptDiff: prev ? cur.applyToAcceptDays - prev.applyToAcceptDays : null,
  };
}

export function summary(ctx: MetricContext) {
  const cur = ctx.client.months[ctx.month];
  const prevKey = prevMonthOf(ctx.client, ctx.month);
  const prev = prevKey ? ctx.client.months[prevKey] : undefined;
  const n = cur.funnel.length;
  const accepted = cur.funnel[n - 1];
  const offers = cur.funnel[n - 2];
  const f = funnel(ctx);
  return {
    month: ctx.month,
    applicants: cur.funnel[0],
    applicantsDiff: prev ? cur.funnel[0] - prev.funnel[0] : null,
    offers,
    offersDiff: prev ? offers - prev.funnel[n - 2] : null,
    accepted,
    target: ctx.info.hireTargetPerMonth,
    applyToAcceptDays: cur.applyToAcceptDays,
    applyToAcceptDiff: prev ? cur.applyToAcceptDays - prev.applyToAcceptDays : null,
    worstStage: f.worstStage,
    worstStageDiffPt: f.worstStage ? f.stages.find((s) => s.name === f.worstStage)?.diffPt ?? null : null,
  };
}

export const METRICS: Record<string, (ctx: MetricContext) => unknown> = { summary, funnel, media, leadtime };
