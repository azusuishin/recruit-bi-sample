/**
 * 選考フローのパターン：候補者が通った選考の並び（例：カジュアル面談 → 1次面接 → 最終面接）を、パターンとして数える。
 * どの選考を「パターンの違い」として数えるかは、会社ごとの設定（数える選考・続いたら1回にまとめる選考）で決める。
 * 新卒（選考状況）と中途で共通に使う。
 */

export interface FlowSettings {
  /** パターンの違いとして数える選考の名前（ここに無い選考は、通っていても無いものとして扱う） */
  counted: string[];
  /** 続けて何回あっても1回として数える選考の名前（例：カジュアル面談） */
  merge: string[];
}

/** 1人分：通った選考の並び（早い順）と結果 */
export interface FlowPerson {
  seq: string[];
  offer: boolean;
  accept: boolean;
}

export const NO_STEP = '（数える選考を通っていない）';

/** 設定に沿って、1人の並びをパターンにする */
export function patternOf(seq: string[], s: FlowSettings): string[] {
  const counted = new Set(s.counted);
  const merge = new Set(s.merge);
  const out: string[] = [];
  for (const name of seq) {
    if (!counted.has(name)) continue;
    if (merge.has(name) && out[out.length - 1] === name) continue;
    out.push(name);
  }
  return out;
}

const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/**
 * データに出てくる選考の種類と、その人数・続けて2回以上あった人数。
 * 並びは「AがBより先に来た人の方が多ければAを先に」で決める（受ける人の少ない選考も、ふつう来る位置に並ぶ）
 */
export function flowKinds(people: FlowPerson[]) {
  const m = new Map<string, { count: number; repeated: number }>();
  const before = new Map<string, number>(); // "A\u0000B" → AがBより先に来た人数
  for (const p of people) {
    const first = new Map<string, number>();
    const repeated = new Set<string>();
    p.seq.forEach((name, i) => {
      if (!first.has(name)) first.set(name, i);
      if (i > 0 && p.seq[i - 1] === name) repeated.add(name);
    });
    for (const [name] of first) {
      const k = m.get(name) ?? { count: 0, repeated: 0 };
      k.count++;
      if (repeated.has(name)) k.repeated++;
      m.set(name, k);
    }
    const names = [...first.entries()];
    for (const [a, ia] of names) for (const [b, ib] of names) if (ia < ib) before.set(`${a}\u0000${b}`, (before.get(`${a}\u0000${b}`) ?? 0) + 1);
  }
  // 残っている中で「自分より先に来た人数（の差）」がいちばん少ないものから順に取り出す。人数で重みを付けるので、少数の例外に引きずられない
  const ahead = (b: string, a: string) => Math.max(0, (before.get(`${b}\u0000${a}`) ?? 0) - (before.get(`${a}\u0000${b}`) ?? 0));
  const rest = [...m.keys()];
  const order: string[] = [];
  while (rest.length) {
    const losses = (a: string) => rest.reduce((n, b) => (b === a ? n : n + ahead(b, a)), 0);
    rest.sort((a, b) => losses(a) - losses(b) || m.get(b)!.count - m.get(a)!.count);
    order.push(rest.shift()!);
  }
  return order.map((name) => ({ name, ...m.get(name)! }));
}

/** 設定に沿ってパターンごとに数える。少人数のパターンは数字を伏せる */
export function flowPatterns(people: FlowPerson[], s: FlowSettings, opts: { top?: number; minCellSize: number }) {
  const top = opts.top ?? 30;
  const m = new Map<string, { steps: string[]; count: number; offer: number; accept: number }>();
  let none = 0;
  for (const p of people) {
    const steps = patternOf(p.seq, s);
    if (!steps.length) {
      none++;
      continue;
    }
    const key = steps.join('\u0000');
    const g = m.get(key) ?? { steps, count: 0, offer: 0, accept: 0 };
    g.count++;
    if (p.offer) g.offer++;
    if (p.accept) g.accept++;
    m.set(key, g);
  }
  const list = [...m.values()].sort((a, b) => b.count - a.count || a.steps.length - b.steps.length);
  const total = list.reduce((n, g) => n + g.count, 0);
  const shown = list.slice(0, top);
  const rest = list.slice(top);
  const row = (g: { steps: string[]; count: number; offer: number; accept: number }) =>
    g.count < opts.minCellSize
      ? { steps: g.steps, suppressed: true as const }
      : { steps: g.steps, suppressed: false as const, count: g.count, share: rate(g.count, total), offer: g.offer, accept: g.accept, offerRate: rate(g.offer, g.count) };
  const top5 = list.slice(0, 5).reduce((n, g) => n + g.count, 0);
  return {
    settings: s,
    patternCount: list.length,
    total,
    none,
    top5Share: rate(top5, total),
    patterns: shown.map(row),
    others: rest.length ? { patterns: rest.length, count: rest.reduce((n, g) => n + g.count, 0) } : null,
    longest: list.reduce((n, g) => Math.max(n, g.steps.length), 0),
  };
}

/** 画面から送られた設定（プレビュー用）を読む。知らない選考名は捨てる */
export function parseFlowPreview(q: Record<string, unknown>, known: Set<string>): FlowSettings | null {
  if (q.preview !== '1') return null;
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter((x): x is string => typeof x === 'string' && known.has(x)).slice(0, 60);
  return { counted: list(q.counted), merge: list(q.merge) };
}

/** 保存する設定の確認 */
export function checkFlowSettings(v: unknown): FlowSettings | string {
  const o = (v ?? {}) as Record<string, unknown>;
  const ok = (x: unknown) => Array.isArray(x) && x.length <= 60 && x.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 60);
  if (!ok(o.counted) || !ok(o.merge)) return '選考フローの設定の形が正しくありません';
  return { counted: [...new Set(o.counted as string[])], merge: [...new Set(o.merge as string[])] };
}
