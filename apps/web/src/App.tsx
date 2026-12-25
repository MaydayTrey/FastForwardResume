import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { ApplicationsPage } from './pages/Applications.tsx';
import { ApplyPage } from './pages/Apply.tsx';
import { GapsPage } from './pages/Gaps.tsx';
import { RoadmapPage } from './pages/Roadmap.tsx';
import { PlanPage } from './pages/Plan.tsx';
import { ListingsPage } from './pages/Listings.tsx';
import { OutcomesPage } from './pages/Outcomes.tsx';
import { PatternsPage } from './pages/Patterns.tsx';
import { ProfilePage } from './pages/Profile.tsx';
import { ResumePage } from './pages/Resume.tsx';
import { SetupPage } from './pages/Setup.tsx';
import { TargetPage } from './pages/Target.tsx';

const PAGES = [
  { id: 'setup', label: 'Setup' },
  { id: 'resume', label: 'Resume' },
  { id: 'profile', label: 'Profile' },
  { id: 'target', label: 'Target role' },
  { id: 'listings', label: 'Listings' },
  { id: 'patterns', label: 'Patterns' },
  { id: 'gaps', label: 'Gaps' },
  { id: 'applications', label: 'Applications' },
  { id: 'outcomes', label: 'Outcomes' },
  { id: 'plan', label: 'Plan' },
  { id: 'roadmap', label: 'Roadmap' },
] as const;
type PageId = (typeof PAGES)[number]['id'];

// The application kit for one listing is at #apply/<listing id>; it belongs to the Listings section.
const kitFromHash = (): string | undefined => /^#apply\/([0-9a-f-]{36})$/i.exec(window.location.hash)?.[1];

const pageFromHash = (): PageId => {
  if (kitFromHash()) return 'listings';
  const id = window.location.hash.replace('#', '');
  return PAGES.some((p) => p.id === id) ? (id as PageId) : 'setup';
};

export function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [kit, setKit] = useState(kitFromHash);
  const [keyConfigured, setKeyConfigured] = useState<boolean>();

  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash());
      setKit(kitFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Pages that call the model need to know whether a key is set.
  useEffect(() => {
    api
      .getApiKeyStatus({})
      .then((k) => setKeyConfigured(k.configured))
      .catch(() => setKeyConfigured(undefined));
  }, [page]);

  const go = (id: PageId) => {
    window.location.hash = id;
  };

  return (
    <>
      <header className="top">
        <div className="brand">FastForwardResume</div>
        <nav aria-label="Sections">
          {PAGES.map((p) => (
            <a key={p.id} href={`#${p.id}`} aria-current={p.id === page ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
        <div className="where">Running on this computer only</div>
      </header>
      <main>
        {page === 'setup' && <SetupPage onKeyChange={setKeyConfigured} />}
        {page === 'resume' && <ResumePage onNext={() => go('profile')} />}
        {page === 'profile' && <ProfilePage keyConfigured={keyConfigured} go={go} />}
        {page === 'target' && <TargetPage keyConfigured={keyConfigured} go={go} />}
        {page === 'listings' && (kit ? <ApplyPage listingId={kit} keyConfigured={keyConfigured} /> : <ListingsPage go={go} />)}
        {page === 'patterns' && <PatternsPage go={go} />}
        {page === 'gaps' && <GapsPage keyConfigured={keyConfigured} />}
        {page === 'applications' && <ApplicationsPage go={go} />}
        {page === 'outcomes' && <OutcomesPage go={go} />}
        {page === 'plan' && <PlanPage />}
        {page === 'roadmap' && <RoadmapPage keyConfigured={keyConfigured} />}
      </main>
    </>
  );
}

export type Go = (id: PageId) => void;
