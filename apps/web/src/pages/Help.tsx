import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SUPPORT_CATEGORIES, type HelpArticle } from '@starticks/shared';
import { Button, EmptyState, Icon, PageSpinner, Skeleton, buttonClass, useAsync } from '@starticks/ui';
import { api } from '../api';
import { Markdown, excerpt } from '../components/Markdown';

const CATEGORY_ICON: Record<string, Parameters<typeof Icon>[0]['name']> = {
  orders: 'ticket',
  payments: 'dollar',
  account: 'user',
  events: 'calendar',
  payouts: 'chart',
  verification: 'shield',
  other: 'help',
};
const categoryLabel = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? 'Something else';

function HelpSearch({ initial = '', autoFocus }: { initial?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(q.trim() ? `/help?q=${encodeURIComponent(q.trim())}` : '/help');
  };
  return (
    <form role="search" className="help-search" onSubmit={submit}>
      <label className="sr-only" htmlFor="help-q">
        Search help articles
      </label>
      <Icon name="search" size={20} />
      <input id="help-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for answers, e.g. refunds" autoFocus={autoFocus} />
      <Button type="submit">Search</Button>
    </form>
  );
}

function ContactCta() {
  return (
    <section className="help-cta" aria-labelledby="help-cta-h">
      <span className="help-cta__icon" aria-hidden="true">
        <Icon name="message" size={24} />
      </span>
      <div>
        <h2 id="help-cta-h">Still need help?</h2>
        <p className="text-sm">Send us a message and a real person will get back to you, usually within a few hours.</p>
      </div>
      <span className="spacer" />
      <Link to="/support/new" className={buttonClass('accent')}>
        Contact support
      </Link>
    </section>
  );
}

export function HelpHome() {
  const [params] = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const res = useAsync(() => api.help({ audience: 'attendees', q: q || undefined }), [q]);

  useEffect(() => {
    document.title = 'Help centre · Starticks';
  }, []);

  const groups = useMemo(() => {
    const list = res.data ?? [];
    return SUPPORT_CATEGORIES.map((c) => ({ ...c, items: list.filter((a) => a.category === c.id) })).filter((g) => g.items.length);
  }, [res.data]);

  return (
    <>
      <section className="help-hero">
        <div className="container help-hero__inner">
          <p className="eyebrow help-hero__eyebrow">Help centre</p>
          <h1>How can we help?</h1>
          <HelpSearch initial={q} />
          {!q && (
            <div className="help-hero__quick text-sm">
              <span>Popular:</span>
              <Link to="/help/where-are-my-tickets">Where are my tickets?</Link>
              <Link to="/help/how-do-refunds-work">Refunds</Link>
              <Link to="/help/reset-your-password">Reset password</Link>
            </div>
          )}
        </div>
      </section>

      <div className="container page help-body">
        {q && (
          <div className="help-results-head">
            <h2>
              {res.loading ? 'Searching…' : `${res.data?.length ?? 0} result${res.data?.length === 1 ? '' : 's'} for “${q}”`}
            </h2>
            <Link to="/help" className="see-all">
              Clear search
            </Link>
          </div>
        )}

        {res.loading && !res.data ? (
          <div className="help-grid">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} h={180} r={16} />
            ))}
          </div>
        ) : res.error ? (
          <EmptyState icon="x" title="Couldn’t load help articles" body={res.error.message} action={<Button variant="secondary" onClick={res.reload}>Try again</Button>} />
        ) : !groups.length ? (
          <EmptyState icon="search" title="No articles match that" body="Try different words, or send us a message and we’ll help directly." action={<Link to="/support/new" className={buttonClass('primary')}>Contact support</Link>} />
        ) : q ? (
          <ul className="help-results">
            {(res.data ?? []).map((a) => (
              <li key={a.id}>
                <Link to={`/help/${a.slug}`} className="help-result card">
                  <span className="text-xs help-result__cat">{categoryLabel(a.category)}</span>
                  <strong>{a.title}</strong>
                  <span className="text-sm muted">{excerpt(a.body)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="help-grid">
            {groups.map((g) => (
              <section key={g.id} className="help-group card" aria-labelledby={`hg-${g.id}`}>
                <div className="help-group__head">
                  <span className="help-group__icon" aria-hidden="true">
                    <Icon name={CATEGORY_ICON[g.id] ?? 'help'} size={20} />
                  </span>
                  <h2 id={`hg-${g.id}`}>{g.label}</h2>
                </div>
                <ul>
                  {g.items.map((a) => (
                    <li key={a.id}>
                      <Link to={`/help/${a.slug}`}>
                        <span>{a.title}</span>
                        <Icon name="chevronRight" size={16} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <ContactCta />
      </div>
    </>
  );
}

function Feedback({ article }: { article: HelpArticle }) {
  const key = `starticks.help.${article.id}`;
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(() => {
    try {
      return (localStorage.getItem(key) as 'yes' | 'no' | null) ?? null;
    } catch {
      return null;
    }
  });
  const send = (helpful: boolean) => {
    const a = helpful ? 'yes' : 'no';
    setAnswer(a);
    try {
      localStorage.setItem(key, a);
    } catch {
      /* private mode */
    }
    void api.helpFeedback(article.id, helpful).catch(() => {});
  };
  return (
    <div className="help-feedback card" aria-live="polite">
      {answer ? (
        <>
          <span className="help-feedback__done" aria-hidden="true">
            <Icon name="check" size={18} />
          </span>
          <p>
            <strong>Thanks for letting us know.</strong>{' '}
            {answer === 'no' && (
              <span className="muted">
                Sorry it didn’t help. <Link to={`/support/new?topic=${article.category}&article=${encodeURIComponent(article.title)}`}>Ask our team</Link> and we’ll sort it out.
              </span>
            )}
          </p>
        </>
      ) : (
        <>
          <strong id="fb-q">Was this helpful?</strong>
          <div className="row" role="group" aria-labelledby="fb-q">
            <Button variant="secondary" size="sm" onClick={() => send(true)}>
              Yes
            </Button>
            <Button variant="secondary" size="sm" onClick={() => send(false)}>
              No
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function HelpArticlePage() {
  const { slug = '' } = useParams();
  const res = useAsync(() => api.helpArticle(slug), [slug]);
  const all = useAsync(() => api.help({ audience: 'attendees' }), []);
  const a = res.data;

  useEffect(() => {
    if (a) document.title = `${a.title} · Help · Starticks`;
  }, [a]);

  if (res.loading && !res.data) return <PageSpinner />;
  if (res.error || !a)
    return (
      <div className="container page">
        <EmptyState
          icon="help"
          title="We couldn’t find that article"
          body="It may have moved. Try searching the help centre."
          action={
            <Link to="/help" className={buttonClass('primary')}>
              Go to the help centre
            </Link>
          }
        />
      </div>
    );

  const related = (all.data ?? []).filter((x) => x.category === a.category && x.id !== a.id).slice(0, 4);
  const updated = new Date(a.updatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <div className="container page help-article">
      <nav className="crumbs text-sm" aria-label="Breadcrumb">
        <Link to="/help">Help centre</Link>
        <Icon name="chevronRight" size={14} />
        <span>{categoryLabel(a.category)}</span>
      </nav>
      <div className="help-article__layout">
        <article className="help-article__main">
          <h1 className="help-article__title">{a.title}</h1>
          <p className="text-sm muted">Updated {updated}</p>
          <Markdown source={a.body} className="md help-article__body" />
          <Feedback article={a} />
        </article>
        <aside className="help-article__side">
          {related.length > 0 && (
            <nav className="card card--pad" aria-labelledby="rel-h">
              <h2 id="rel-h" className="help-side__title">
                More in {categoryLabel(a.category)}
              </h2>
              <ul className="help-side__list">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link to={`/help/${r.slug}`}>{r.title}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="card card--pad help-side__contact">
            <strong>Can’t find what you need?</strong>
            <p className="text-sm muted">Our team can look at your order or account directly.</p>
            <Link to={`/support/new?topic=${a.category}`} className={buttonClass('primary', 'md', { block: true })}>
              Contact support
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
