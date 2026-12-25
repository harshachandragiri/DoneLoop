import { LANGUAGES, type Language } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';

/** The same texts in another language, in the same order. The originals stay until the translation arrives, and if it fails. */
export function useTranslated(texts: string[], language: Language | null) {
  const q = useQuery({ queryKey: ['translate', language, texts], queryFn: async () => (await api.translate({ texts, language: language! })).texts, enabled: language !== null && texts.length > 0, staleTime: Infinity, retry: false });
  const done = language !== null && q.data !== undefined;
  return { texts: done ? q.data! : texts, done, status: language === null ? '' : q.isError ? 'Could not translate this. Showing the original.' : done ? 'Translated by Sarvam' : 'Translating' };
}

export function ReadIn({ language, onChange, status }: { language: Language | null; onChange: (l: Language | null) => void; status: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
      <label className="inline-flex items-center gap-2">
        Read in
        <select className="h-11 rounded-xl border border-line bg-solid px-3 text-ink" value={language ?? ''} onChange={(e) => onChange((e.target.value || null) as Language | null)}>
          <option value="">Original</option>
          {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <span role="status">{status}</span>
    </div>
  );
}
