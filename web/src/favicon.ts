/**
 * ブラウザのタブのアイコン（favicon）を会社ごとに切り替える。
 * 画像は web/public/favicons/<会社ID>.png に置く（正方形・背景は透明。64×64 で十分）。
 * 1つのURLでは1社だけを扱うので、まずURL（ホスト名）で会社を決める。ログイン前の画面にも出るようにするため。
 * 手元（localhost）など一覧にないURLでは、ログインした人の会社のアイコンを出す。
 */

/** URL（ホスト名）→ 会社ID。会社ごとのURLを足したら、ここにも1行足す */
const SITE_CLIENT: Record<string, string> = {
  'recruit-bi.azu-rite.workers.dev': 'genetec-28',
};

/** アイコンの画像がある会社 */
const HAS_ICON = new Set(['genetec-28']);

function apply(clientId: string | undefined) {
  if (!clientId || !HAS_ICON.has(clientId)) return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/png';
  link.href = `/favicons/${clientId}.png`;
}

/** 画面を開いたときに呼ぶ（URLで決まる会社） */
export function setSiteFavicon() {
  apply(SITE_CLIENT[location.hostname]);
}

/** ログイン後に呼ぶ。URLで会社が決まっていないときだけ、ログインした人の会社のアイコンにする */
export function setViewerFavicon(clientId: string | undefined) {
  if (SITE_CLIENT[location.hostname]) return;
  apply(clientId);
}
