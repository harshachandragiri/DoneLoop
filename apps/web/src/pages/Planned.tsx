import { Link } from 'react-router';
import { PageHeader, Panel } from '../ui/kit.tsx';

/** An honest placeholder. Unbuilt pages never show sample data. */
export function Planned({ title, will }: { title: string; will: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Panel>
        <h2 className="text-xl font-semibold">Not available yet</h2>
        <p className="mt-1 max-w-[62ch] text-mute">{will}</p>
      </Panel>
    </>
  );
}

export function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">There is nothing at this address.</PageHeader>
      <Link to="/" className="font-semibold text-accent">Go to Overview</Link>
    </>
  );
}
