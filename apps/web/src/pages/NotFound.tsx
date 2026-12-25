import { Link } from 'react-router';
import { PageHeader } from '../ui/kit.tsx';

export function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">There is nothing at this address.</PageHeader>
      <Link to="/" className="font-semibold text-accent">Go to Overview</Link>
    </>
  );
}
