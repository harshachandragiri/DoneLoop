import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { api, ApiError } from './api.ts';
import './index.css';
import { Overview } from './pages/Overview.tsx';
import { Documents } from './pages/Documents.tsx';
import { GoalPage } from './pages/Goal.tsx';
import { CheckPage } from './pages/Check.tsx';
import { Stop } from './pages/Stop.tsx';
import { NotFound, Planned } from './pages/Planned.tsx';
import { Progress } from './pages/Progress.tsx';
import { Schedule } from './pages/Schedule.tsx';
import { Settings } from './pages/Settings.tsx';
import { AssistProvider } from './assist.tsx';
import { TestPage } from './pages/Test.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { SamplePage } from './ui/Sample.tsx';
import { Shell } from './ui/Shell.tsx';

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && e instanceof ApiError && e.retryable } },
});

function App() {
  return (
    <Routes>
      <Route path="welcome" element={<Welcome />} />
      <Route element={<Shell />}>
        <Route index element={<Overview />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="progress" element={<Progress />} />
        <Route path="documents" element={<Documents />} />
        <Route path="goal" element={<GoalPage />} />
        <Route path="check" element={<CheckPage />} />
        <Route path="check/test" element={<TestPage />} />
        <Route path="sample" element={<SamplePage />} />
        <Route path="stop" element={<Stop />} />
        <Route path="control-tower" element={<Planned title="Control Tower" will="Every AI run, step by step, including retries and failures." />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

const root = createRoot(document.getElementById('root')!);
// These two addresses are opened from links, so they start a guest session by themselves. Everyone else chooses first.
const direct = /^\/(sample|stop)$/.test(window.location.pathname);
const me = await (direct ? api.me() : api.current()).catch(() => undefined);
if (me) client.setQueryData(['me'], me);
root.render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        {me === null ? <Welcome /> : <AssistProvider><App /></AssistProvider>}
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
