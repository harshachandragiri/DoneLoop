import type { DocumentInfo } from '@doneloop/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';

const LONGEST = 1400;
const LIMIT = 900_000;
/** A smaller copy is enough to see what is there, and costs less to send. */
async function small(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('The picture could not be loaded. Try again.');
  const picture = await createImageBitmap(await res.blob()).catch(() => null);
  if (!picture) throw new Error('This picture could not be opened.');
  for (let longest = LONGEST; longest >= 500; longest -= 300) {
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext('2d')!;
    // A JPEG has no transparency. Without this, a clear background turns black.
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', 0.82);
    if (data.length <= LIMIT) return data;
  }
  throw new Error('This picture is too detailed to send.');
}

/** Sits in the reading window, which is a white page in both themes. */
export function Picture({ doc }: { doc: DocumentInfo }) {
  const url = `/api/v1/documents/${doc.id}/file`;
  const [question, setQuestion] = useState('');
  const ask = useMutation({ mutationFn: async (q: string) => ({ q, text: (await api.askPicture(doc.id, { question: q, image: await small(url) })).text }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim().length >= 3) ask.mutate(question.trim());
  };
  return (
    <section aria-label="The picture" className="flex flex-col gap-3 border-b border-[#d5deee] pb-5">
      <img src={url} alt={`Uploaded picture: ${doc.name}`} className="max-h-[45dvh] self-center rounded-lg border border-[#d5deee] object-contain" />
      <form className="flex flex-wrap gap-2.5" onSubmit={submit}>
        <input aria-label="Ask about this picture" maxLength={300} value={question} placeholder="What does this diagram show?" className="h-12 min-w-0 flex-[1_1_200px] rounded-xl border border-[#7a89a6] bg-white px-4 placeholder:text-[#4a5872]" onChange={(e) => setQuestion(e.target.value)} />
        <button type="submit" disabled={ask.isPending || question.trim().length < 3} className="min-h-12 rounded-xl bg-[#1f4fd0] px-5 font-semibold text-white disabled:opacity-60">{ask.isPending ? 'Looking' : 'Ask'}</button>
      </form>
      <div aria-live="polite">
        {ask.error && <p className="rounded-lg bg-[#fdeceb] p-3 font-medium text-[#8f1d18]">{ask.error.message}</p>}
        {ask.data && <div className="rounded-lg bg-[#eaf1ff] p-3"><p className="font-semibold break-words">{ask.data.q}</p><p className="mt-1 whitespace-pre-line">{ask.data.text}</p><p className="mt-2 text-sm text-[#4a5872]">What the AI sees in the picture. It can be wrong, so compare it with the picture.</p></div>}
      </div>
    </section>
  );
}
