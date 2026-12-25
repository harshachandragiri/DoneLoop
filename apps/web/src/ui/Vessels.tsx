/** One glass vessel per topic. Liquid is proven understanding only, so finishing a topic never fills it. */
export function Vessels({ topics }: { topics: { id: string; title: string; proven: number | null }[] }) {
  return (
    <ol aria-label="Proof by topic" className="m-0 flex h-40 list-none items-end gap-1 p-0 sm:h-52 sm:gap-2">
      {topics.map((t) => (
        <li key={t.id} title={t.title} className={`relative h-full min-w-0 flex-1 overflow-hidden rounded-t rounded-b-2xl border-[1.5px] border-t-[3px] bg-well ${t.proven === null ? 'border-dashed border-line' : 'border-solid border-accent'}`}>
          <span className="sr-only">{`${t.title}: ${t.proven === null ? 'not assessed' : `${t.proven}% proven`}`}</span>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-proof" style={{ height: `${t.proven ?? 0}%` }} />
        </li>
      ))}
    </ol>
  );
}
