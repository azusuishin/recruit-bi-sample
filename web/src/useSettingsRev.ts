import { useEffect, useRef } from 'react';
import { settingsRev, type SettingsSection } from './api';

/** 設定の画面を開いたときの、その部分の版の番号を覚えておく（保存のときに送る。api.ts の saveSettings） */
export function useSettingsRev(clientId: string, section: SettingsSection, fy?: string) {
  const rev = useRef<number | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    settingsRev(clientId, section, fy).then((r) => alive && (rev.current = r));
    return () => {
      alive = false;
    };
  }, [clientId, section, fy]);
  return rev;
}
