import { LANGUAGES } from '@doneloop/shared';
import { useState } from 'react';

const KEY = 'dl-file-language';
/** The language files are written in. The last choice is remembered, because people mostly upload in one. */
export const fileLanguage = (): string => {
  const l = localStorage.getItem(KEY);
  return l && l in LANGUAGES ? l : 'en-IN';
};
export function FileLanguage() {
  const [language, setLanguage] = useState(fileLanguage);
  return (
    <label className="mt-1 flex items-center justify-between gap-3 border-t border-line px-3 pt-2 pb-1 text-sm text-mute">
      Files are in
      <select
        className="h-9 rounded-lg border border-line bg-well px-2 text-ink" value={language}
        onChange={(e) => {
          localStorage.setItem(KEY, e.target.value);
          setLanguage(e.target.value);
        }}
      >
        {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
}
