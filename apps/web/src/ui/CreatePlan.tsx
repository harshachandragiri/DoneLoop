import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAssist } from '../assist.tsx';
import { GoalForm } from '../pages/Goal.tsx';
import { Assistant } from './Assistant.tsx';
import { Icon } from './kit.tsx';

/** Two complete ways to the same plan: say it, or fill it in. What is said can be moved to the form and back. */
export function CreatePlan() {
  const { form, filled, chat, setChat, setStage } = useAssist();
  const [params] = useSearchParams();
  const [way, setWay] = useState<'talk' | 'form'>(form.title || params.get('way') === 'form' ? 'form' : 'talk');
  const seen = useRef(filled);
  useEffect(() => {
    if (filled === seen.current) return;
    seen.current = filled;
    setWay('form');
  }, [filled]);
  // With the chat already open beside the page, a second copy of it here would only confuse.
  const shown = chat ? 'form' : way;
  useEffect(() => {
    setStage(shown === 'talk');
    return () => setStage(false);
  }, [shown, setStage]);
  const pick = (w: typeof way) => {
    if (w === 'talk') setChat(false);
    setWay(w);
  };
  const tab = (w: typeof way, icon: 'mic' | 'doc', label: string) => (
    <button type="button" aria-pressed={shown === w} onClick={() => pick(w)} className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 font-semibold whitespace-nowrap sm:flex-none ${shown === w ? 'bg-accent text-on-accent' : 'text-mute hover:text-ink'}`}><Icon name={icon} size={18} />{label}</button>
  );
  return (
    <>
      <div role="group" aria-label="How do you want to make your plan?" className="flex gap-1 rounded-2xl border border-line bg-solid p-1 sm:self-start">
        {tab('talk', 'mic', 'Talk or chat')}
        {tab('form', 'doc', 'Fill in a form')}
      </div>
      {shown === 'form' ? <GoalForm onChat={() => pick('talk')} /> : (
        <section aria-label="Make a plan by talking" className="glass h-[max(430px,calc(100dvh-365px))] lg:h-[max(500px,calc(100dvh-250px))] p-4 sm:p-6"><Assistant stage start={params.get('say') ?? ''} /></section>
      )}
    </>
  );
}
