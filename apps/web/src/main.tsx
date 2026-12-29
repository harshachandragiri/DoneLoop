import type { Role } from '@doneloop/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { api, ApiError } from './api.ts';
import './index.css';
import { Overview } from './pages/Overview.tsx';
import { Documents } from './pages/Documents.tsx';
import { GoalPage } from './pages/Goal.tsx';
import { CheckPage } from './pages/Check.tsx';
import { ReviewPage } from './pages/Review.tsx';
import { Stop } from './pages/Stop.tsx';
import { NotFound } from './pages/NotFound.tsx';
import { AiCosts } from './pages/AiCosts.tsx';
import { Tower } from './pages/Tower.tsx';
import { Progress } from './pages/Progress.tsx';
import { Schedule } from './pages/Schedule.tsx';
import { Settings } from './pages/Settings.tsx';
import { AssistProvider } from './assist.tsx';
import { TestPage } from './pages/Test.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Institutes, InstitutePage, PlatformPage } from './pages/Institutes.tsx';
import { ClassPage } from './pages/Class.tsx';
import { Courses } from './pages/Courses.tsx';
import { Students } from './pages/Students.tsx';
import { JoinPage } from './pages/Join.tsx';
import { Groups } from './pages/Groups.tsx';
import { StaffShell } from './ui/StaffShell.tsx';
import { Gate } from './ui/Password.tsx';
import { Shell } from './ui/Shell.tsx';

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && e instanceof ApiError && e.retryable } },
});

/** Keeps links to a page's old address working, with the topic they point at. */
function Moved({ to }: { to: string }) {
  return <Navigate to={to + useLocation().search} replace />;
}

/** Each role has its own pages. The server checks the role again for every request. */
function App({ role }: { role: Role }) {
  if (role !== 'learner')
    return (
      <Routes>
        <Route path="welcome" element={<Welcome />} />
        <Route element={<StaffShell />}>
          {role === 'super' ? (
            <>
              <Route index element={<PlatformPage />} />
              <Route path="institutes" element={<Institutes />} />
              <Route path="ai-costs" element={<AiCosts />} />
              <Route path="institutes/:id" element={<InstitutePage />} />
            </>
          ) : (
            <>
              <Route index element={<ClassPage />} />
              <Route path="groups" element={<Groups />} />
              <Route path="courses" element={<Courses />} />
              <Route path="students" element={<Students />} />
              <Route path="documents" element={<Documents />} />
            </>
          )}
          <Route path="review/:token" element={<ReviewPage />} />
          <Route path="trace-panel" element={<Tower />} />
          <Route path="control-tower" element={<Moved to="/trace-panel" />} />
          <Route path="settings" element={<Settings />} />
          <Route path="sample" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    );
  return (
    <Routes>
      <Route path="welcome" element={<Welcome />} />
      <Route element={<Shell />}>
        <Route index element={<Overview />} />
        <Route path="test-tubes" element={<Moved to="/progress?show=tubes" />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="progress" element={<Progress />} />
        <Route path="documents" element={<Documents />} />
        <Route path="plan" element={<GoalPage />} />
        <Route path="prove/:topic?/:step?" element={<CheckPage />} />
        <Route path="review/:token" element={<ReviewPage />} />
        <Route path="practice-test" element={<TestPage />} />
        <Route path="join/:token" element={<JoinPage />} />
        <Route path="sample" element={<Navigate to="/" replace />} />
        <Route path="stop" element={<Stop />} />
        <Route path="trace-panel" element={<Tower />} />
        <Route path="control-tower" element={<Moved to="/trace-panel" />} />
        <Route path="settings" element={<Settings />} />
        <Route path="goal" element={<Moved to="/plan" />} />
        <Route path="check" element={<Moved to="/prove" />} />
        <Route path="check/test" element={<Moved to="/practice-test" />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

const root = createRoot(document.getElementById('root')!);
const me = await api.current().catch(() => undefined);
// Work made before accounts were needed has no email, so its owner creates an account first.
const out = me === null || (me && !me.email && !me.sample);
// Opened from a link in a message, and needs no account.
const open = window.location.pathname === '/stop' && <Stop />;
const gated = me && !out && (me.mustChangePassword || (me.institute?.paused && (me.role === 'admin' || me.managed)));
if (me && !out) client.setQueryData(['me'], me);
root.render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        {out ? open ? <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 p-5 sm:p-10">{open}</main> : <Welcome /> : gated ? <Gate me={me} /> : <AssistProvider><App role={me?.role ?? 'learner'} /></AssistProvider>}
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
