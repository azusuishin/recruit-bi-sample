/**
 * かんりくんの「テスト」用のダミーアカウント（例：氏名「AZUテスト」）を数えないための判定。
 * 氏名は判定にだけ使い、取り込み後のデータには残さない。
 */

/** 氏名にこの言葉が入っていれば、テスト用として数えない */
export const TEST_NAME_WORDS = ['テスト'];

/** 氏名の列か（氏名・姓・名と、そのカナ・フリガナの列） */
export function isNameColumn(header: string): boolean {
  const h = header.trim();
  return /^(氏名|姓|名|フリガナ|ふりがな)/.test(h) || h.includes('氏名');
}

/** 氏名の列のどれかに、決まった言葉が入っていればテスト用 */
export function isTestAccount(nameValues: string[], words: string[] = TEST_NAME_WORDS): boolean {
  return nameValues.some((v) => words.some((w) => (v ?? '').includes(w)));
}
