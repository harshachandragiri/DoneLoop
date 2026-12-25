import type { Drawing } from '@doneloop/shared';
import { Excalidraw, exportToCanvas, getNonDeletedElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';

type Elements = ReturnType<ExcalidrawImperativeAPI['getSceneElements']>;
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);

/** Reads the words and arrows from the board itself, so they do not depend on a model that looks at the picture. */
export function read(elements: Elements): Omit<Drawing, 'image'> {
  const inside = new Map<string, string>();
  for (const e of elements) if (e.type === 'text' && e.containerId) inside.set(e.containerId, tidy(e.originalText));
  const name = (id: string | undefined) => {
    const e = elements.find((x) => x.id === id);
    return e ? (inside.get(e.id) ?? (e.type === 'text' ? tidy(e.originalText) : '')) : '';
  };
  return {
    labels: elements.flatMap((e) => (e.type === 'text' && tidy(e.originalText) ? [tidy(e.originalText)] : [])).slice(0, 60),
    arrows: elements.flatMap((e) => (e.type === 'arrow' ? [{ from: name(e.startBinding?.elementId), to: name(e.endBinding?.elementId), label: inside.get(e.id) ?? '' }] : [])).slice(0, 60),
    shapes: Math.min(5000, elements.length),
  };
}
/** The drawing as a small JPEG with its words. The picture is left out when it cannot be made small enough. */
export async function snapshot(api: ExcalidrawImperativeAPI): Promise<Drawing | undefined> {
  const elements = getNonDeletedElements(api.getSceneElements());
  if (!elements.length) return undefined;
  const facts = read(elements as Elements);
  try {
    const canvas = await exportToCanvas({ elements, files: null, maxWidthOrHeight: 1000, appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false } });
    const image = canvas.toDataURL('image/jpeg', 0.8);
    return { ...facts, image: image.length <= 900_000 ? image : null };
  } catch {
    return { ...facts, image: null };
  }
}

export default function Board({ onReady }: { onReady: (api: ExcalidrawImperativeAPI) => void }) {
  return (
    <div className="h-[min(60dvh,460px)] overflow-hidden rounded-xl border border-line contain-paint">
      <Excalidraw
        excalidrawAPI={onReady}
        theme={document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}
        initialData={{ appState: { currentItemFontFamily: 6, currentItemRoughness: 0 } }}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: false, changeViewBackgroundColor: false }, tools: { image: false } }}
      />
    </div>
  );
}
