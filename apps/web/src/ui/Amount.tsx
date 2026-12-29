/** A number with its sign and unit. It says what is wrong in place of the unit. */
export function Amount({ id, label, unit, sign = '₹', value, problem, onChange }: { id: string; label: string; unit: string; sign?: string; value: string; problem?: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">{label}</label>
      <span className={`flex h-12 items-center gap-2 rounded-xl border bg-well px-4 focus-within:border-accent ${problem ? 'border-bad' : 'border-line'}`}>
        {sign === '₹' && <span aria-hidden="true" className="text-mute">₹</span>}
        <input id={id} type="number" inputMode="decimal" min={0} step="any" value={value} aria-invalid={Boolean(problem)} aria-describedby={`${id}-unit`} onChange={(e) => onChange(e.target.value)} className="h-full min-w-0 flex-1 bg-transparent tabular-nums outline-none" />
        {sign !== '₹' && <span aria-hidden="true" className="text-mute">{sign}</span>}
      </span>
      <span id={`${id}-unit`} className={`text-sm ${problem ? 'text-bad' : 'text-mute'}`}>{problem ?? unit}</span>
    </div>
  );
}
