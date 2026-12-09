/**
 * ゼネテック様28卒の画面を確認するための「架空の」候補者データを作る。
 * 形はかんりくんの出力を取り込んだ後と同じ。実在の人物・学校とは関係ない。
 *   npm run sample:selection --workspace api
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { hiramekiOf, type Candidate } from '../src/selection.js';

const formula = JSON.parse(readFileSync(path.resolve(process.cwd(), 'config/formulas/genetec-28.json'), 'utf8'));

let seed = 28;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

const schools = [
  { name: '北辰工業大学', group: '上位国公立', dev: 61, faculties: ['工', '情報理工'] },
  { name: '青葉理科大学', group: 'GMARCH', dev: 57, faculties: ['理工', '工'] },
  { name: '東都情報大学', group: '日東駒専', dev: 50, faculties: ['情報', '経営'] },
  { name: '南海技術大学', group: '中堅国公立', dev: 54, faculties: ['工'] },
  { name: '湾岸大学', group: 'その他私立', dev: 44, faculties: ['経済', '工'] },
  { name: '中央学園大学', group: 'その他私立', dev: 47, faculties: ['理工', '文'] },
  { name: '西都大学', group: 'その他旧帝', dev: 66, faculties: ['工', '理'] },
  { name: '山並工科大学', group: 'その他私立', dev: 41, faculties: ['工'] },
];
const prefs = ['東京都', '神奈川県', '埼玉県', '千葉県', '大阪府', '愛知県', '福岡県', '北海道'];
const classes = [
  { cls: 'DR', routes: ['OfferBox', 'アカリク', 'キャリアドラフト'], w: 0.43 },
  { cls: 'ゼネテック人材紹介', routes: ['人材紹介'], w: 0.36 },
  { cls: 'AZU人材紹介', routes: ['人材紹介'], w: 0.16 },
  { cls: 'その他', routes: ['自社サイト', '合同説明会'], w: 0.05 },
];
// 月ごとのエントリー数（28卒の動き出しを想定した架空の形）
const monthly: [string, number][] = [
  ['2026-06', 40], ['2026-07', 95], ['2026-08', 160], ['2026-09', 120], ['2026-10', 150], ['2026-11', 210], ['2026-12', 25],
];
const asOf = '2026-12-03';

const addDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const steps: { reach: string; p: number; stop?: string; gap: number }[] = [
  { reach: '説明会予約', p: 0.83, gap: 3 },
  { reach: '__attend', p: 0.8, stop: '説明会不参加', gap: 10 },
  { reach: '__answer', p: 0.94, gap: 0 },
  { reach: '選考希望', p: 0.9, gap: 0 },
  { reach: '1次面接予約', p: 0.63, gap: 6 },
  { reach: '__1attend', p: 0.9, stop: '1次面接不参加', gap: 8 },
  { reach: '1次面接合格', p: 0.46, stop: '1次面接不合格', gap: 2 },
  { reach: '2次面接予約', p: 0.68, gap: 7 },
  { reach: '__2attend', p: 0.93, stop: '2次面接不参加', gap: 9 },
  { reach: '2次面接合格', p: 0.62, stop: '2次面接不合格', gap: 2 },
  { reach: '対面最終面接予約', p: 0.83, gap: 8 },
  { reach: '__fattend', p: 0.87, stop: '最終面接不参加', gap: 10 },
  { reach: '最終面接合格', p: 0.75, stop: '最終面接不合格', gap: 3 },
  { reach: '内定承諾', p: 0.65, gap: 14 },
  { reach: '入社予定', p: 0.75, gap: 20 },
];

const candidates: Candidate[] = [];
let n = 0;
for (const [month, count] of monthly) {
  for (let i = 0; i < count; i++) {
    const day = String(1 + Math.floor(rnd() * (month === '2026-12' ? 3 : 28))).padStart(2, '0');
    const entryDate = `${month}-${day}`;
    const s = pick(schools);
    const r = rnd();
    let acc = 0;
    const c = classes.find((x) => (acc += x.w) >= r) ?? classes[3];
    const dev = Math.round((s.dev + (rnd() - 0.5) * 6) * 2) / 2;
    const milestones: Record<string, string> = { エントリー: entryDate };
    let date = entryDate;
    let status = 'エントリー';
    // 上位校ほど選考が進みやすい架空の傾向
    const boost = dev >= 60 ? 0.06 : dev < 46 ? -0.08 : 0;
    for (const st of steps) {
      date = addDays(date, st.gap + Math.floor(rnd() * 5));
      if (date > asOf) break;
      if (rnd() > Math.min(0.99, st.p + boost)) {
        if (st.stop) {
          milestones[st.stop] = date;
          status = st.stop;
        } else if (st.reach === '__answer') {
          milestones['アンケート未回答'] = date;
          status = 'アンケート未回答';
        } else if (st.reach === '選考希望') {
          milestones['選考非希望'] = date;
          status = '選考非希望';
        }
        break;
      }
      if (st.reach.startsWith('__')) continue;
      milestones[st.reach] = date;
      status = st.reach;
    }
    if (milestones['最終面接合格']) milestones['内定'] = milestones['最終面接合格'];
    // ひらめきテストの案内：1次面接予約まで進んだ人と一部の人が、選考希望の後にフローで「ひらめきテスト未受検」を通る（架空）。
    // 乱数を引く順番を変えると他の数字も変わるため、下の候補者の組み立ての中（元と同じ位置）で引く
    const hiramekiField = () => {
      const guided = milestones['1次面接予約'] || rnd() < 0.3;
      if (guided && milestones['選考希望']) milestones['ひらめきテスト未受検'] = milestones['選考希望'];
      return hiramekiOf(formula.hirameki, milestones);
    };
    const jobType = milestones['1次面接予約'] ? pick(['組み込みエンジニア(ソフト)', '組み込みエンジニア(ソフト)', '組み込みエンジニア(ソフト)', '組み込みエンジニア(ハード)', '組み込みエンジニア(ハード)']) : undefined;
    const interviewer1 = milestones['1次面接合格'] || milestones['1次面接不合格'] ? pick(['面接官A', '面接官B', '面接官C', '面接官D', '面接官E']) : undefined;
    const stopped = ['1次面接不合格', '2次面接不合格', '最終面接不合格'].some((m) => milestones[m]);
    const declined = ['説明会不参加', '選考非希望', '1次面接不参加', '2次面接不参加', '最終面接不参加'].some((m) => milestones[m]);
    candidates.push({
      id: `S${String(++n).padStart(5, '0')}`,
      entryDate,
      school: s.name,
      faculty: pick(s.faculties),
      gender: rnd() < 0.72 ? '男性' : '女性',
      pref: pick(prefs),
      bunri: rnd() < 0.85 ? '理系' : '文系',
      univGroup: s.group,
      deviation: rnd() < 0.04 ? null : dev,
      firstEntryClass: c.cls,
      firstEntryRoute: pick(c.routes),
      status,
      hirameki: hiramekiField(),
      selectionState: milestones['内定承諾'] ? '内定承諾' : stopped ? '不合格' : declined ? '選考辞退' : '選考中',
      interviewer1,
      jobType,
      pastAccept: rnd() < 0.3 ? pick(['2024', '2025', '2026']) : 'なし',
      milestones,
    });
  }
}

const out = path.resolve(process.cwd(), 'data/sample/genetec-28.json');
writeFileSync(out, JSON.stringify({ asOf, sampleData: true, targets: { '組み込みエンジニア(ソフト)': 24, '組み込みエンジニア(ハード)': 5 }, candidates }) + '\n');
console.log(`架空の候補者 ${candidates.length}人 → ${out}`);
