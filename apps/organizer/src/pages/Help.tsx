import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { type HelpArticle } from '@starticks/shared';
import { SUPPORT_CATEGORIES } from '../i18n/shared';
import { Alert, Button, EmptyState, Icon, Skeleton, buttonClass, cx, useAsync } from '@starticks/ui';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { Markdown, excerpt } from '../components/Markdown';
import { longDate } from '../lib';
import { t } from '../i18n';

const catLabel = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? t('help.other');
const CAT_ICON: Record<string, 'ticket' | 'dollar' | 'user' | 'calendar' | 'shield' | 'help'> = {
  orders: 'ticket',
  payments: 'dollar',
  account: 'user',
  events: 'calendar',
  payouts: 'dollar',
  verification: 'shield',
  other: 'help',
};

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = window.setTimeout(() => setD(v), ms);
    return () => window.clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function HelpPage() {
  usePageHeader({ title: t('help.helpCentre') });
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const dq = useDebounced(q.trim(), 250);
  const list = useAsync(() => api.help({ audience: 'organizers', q: dq || undefined }), [dq]);
  const all = useAsync(() => api.help({ audience: 'organizers' }), []);

  const cats = useMemo(() => SUPPORT_CATEGORIES.filter((c) => (all.data ?? []).some((a) => a.category === c.id)), [all.data]);
  const shown = (list.data ?? []).filter((a) => cat === 'all' || a.category === cat);
  const groups = SUPPORT_CATEGORIES.map((c) => ({ ...c, items: shown.filter((a) => a.category === c.id) })).filter((g) => g.items.length);

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <section className="helphero card">
        <span className="eyebrow">{t('help.helpOrganizers')}</span>
        <h2>{t('help.howHelp')}</h2>
        <label className="helpsearch">
          <Icon name="search" size={20} />
          <span className="sr-only">{t('help.searchHelpArticles')}</span>
          <input type="search" value={q} placeholder={t('help.searchPayoutsVerificationRefunds')} onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button className="helpsearch__clear" onClick={() => setQ('')} aria-label={t('help.clearSearch')}>
              <Icon name="x" size={16} />
            </button>
          )}
        </label>
        {cats.length > 0 && (
          <div className="helpcats" role="group" aria-label={t('help.filterTopic')}>
            <button className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>
              {t('help.allTopics')}
            </button>
            {cats.map((c) => (
              <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {list.error && <Alert tone="error">{t('help.couldntLoadHelpArticles', { message: list.error.message })}</Alert>}

      <div className="help-grid">
        <div className="stack" style={{ '--gap': '20px', minWidth: 0 } as React.CSSProperties}>
          {list.loading && !list.data ? (
            <div className="card section stack">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} h={56} />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <div className="card">
              <EmptyState
                icon="search"
                title={dq ? t('help.noArticlesMatchDq', { dq }) : t('help.noArticles')}
                body={t('help.tryOtherWordsAsk')}
                action={
                  <Link to="/support/new" className={buttonClass('primary')}>
                    {t('help.contactSupport')}
                  </Link>
                }
              />
            </div>
          ) : (
            <>
              {dq && (
                <p className="muted text-sm" aria-live="polite">
                  {t('help.lengthResult', { count: shown.length })} {t('help.dq', { dq })}
                </p>
              )}
              {groups.map((g) => (
                <section key={g.id} className="card section" aria-labelledby={`hc-${g.id}`}>
                  <div className="section__head">
                    <span className="helpcat__icon" aria-hidden="true">
                      <Icon name={CAT_ICON[g.id] ?? 'help'} size={18} />
                    </span>
                    <h2 id={`hc-${g.id}`}>{g.label}</h2>
                    <span className="spacer" />
                    <span className="text-xs muted">
                      {t('help.lengthArticle', { count: g.items.length })}
                    </span>
                  </div>
                  <ul className="helplist">
                    {g.items.map((a) => (
                      <li key={a.id}>
                        <Link to={`/help/${a.slug}`} className="helplist__row">
                          <span className="helplist__main">
                            <strong>{a.title}</strong>
                            <span className="text-sm muted">{excerpt(a.body)}</span>
                          </span>
                          <Icon name="chevronRight" size={18} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
        <ContactCard />
      </div>
    </div>
  );
}

function ContactCard({ category }: { category?: string }) {
  return (
    <aside className="card helpcontact" aria-label={t('help.contactSupport')}>
      <span className="helpcontact__icon" aria-hidden="true">
        <Icon name="message" size={22} />
      </span>
      <h3>{t('help.stillNeedHelp')}</h3>
      <p className="muted text-sm">{t('help.sendUsMessageChat')}</p>
      <Link to={`/support/new${category ? `?category=${category}` : ''}`} className={buttonClass('primary', 'md', { block: true })}>
        {t('help.contactSupport')}
      </Link>
      <Link to="/support" className="text-sm helpcontact__link">
        {t('help.viewMyRequests')}
      </Link>
    </aside>
  );
}

export function HelpArticlePage() {
  const { slug = '' } = useParams();
  const a = useAsync(() => api.helpArticle(slug), [slug]);
  const all = useAsync(() => api.help({ audience: 'organizers' }), []);
  usePageHeader({ title: a.data?.title ?? t('help.helpCentre'), back: { to: '/help', label: t('help.helpCentre') } });
  const related = (all.data ?? []).filter((x) => a.data && x.category === a.data.category && x.id !== a.data.id).slice(0, 4);

  if (a.error)
    return (
      <div className="card">
        <EmptyState
          icon="help"
          title={t('help.couldntFindArticle')}
          body={t('help.mayHaveMovedSearch')}
          action={
            <Link to="/help" className={buttonClass('primary')}>
              {t('help.goHelpCentre')}
            </Link>
          }
        />
      </div>
    );

  return (
    <div className="help-grid">
      <article className="card helparticle" aria-labelledby="ha-title">
        {!a.data ? (
          <div className="stack">
            <Skeleton h={32} w="70%" />
            <Skeleton h={16} />
            <Skeleton h={16} w="90%" />
            <Skeleton h={16} w="80%" />
          </div>
        ) : (
          <>
            <nav className="text-xs helparticle__crumbs" aria-label={t('help.breadcrumb')}>
              <Link to="/help">{t('help.helpCentre')}</Link>
              <Icon name="chevronRight" size={12} />
              <span>{catLabel(a.data.category)}</span>
            </nav>
            <h2 id="ha-title" className="helparticle__title">
              {a.data.title}
            </h2>
            <p className="text-xs muted">{t('help.updatedLongdate', { longDate: longDate(a.data.updatedAt) })}</p>
            <Markdown source={a.data.body} className="md helparticle__body" />
            <Feedback article={a.data} />
          </>
        )}
      </article>
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        {related.length > 0 && (
          <section className="card section" aria-labelledby="ha-related">
            <div className="section__head">
              <h2 id="ha-related" className="h3">
                {t('help.relatedArticles')}
              </h2>
            </div>
            <ul className="helplist helplist--compact">
              {related.map((r) => (
                <li key={r.id}>
                  <Link to={`/help/${r.slug}`} className="helplist__row">
                    <span className="helplist__main">
                      <strong>{r.title}</strong>
                    </span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ContactCard category={a.data?.category} />
      </div>
    </div>
  );
}

function Feedback({ article }: { article: HelpArticle }) {
  const key = `starticks.help.fb.${article.id}`;
  const [sent, setSent] = useState<'yes' | 'no' | null>(() => {
    try {
      return (sessionStorage.getItem(key) as 'yes' | 'no' | null) ?? null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  async function vote(helpful: boolean) {
    setBusy(true);
    try {
      await api.helpFeedback(article.id, helpful);
    } catch {
      /* feedback is best-effort */
    }
    const v = helpful ? 'yes' : 'no';
    setSent(v);
    try {
      sessionStorage.setItem(key, v);
    } catch {
      /* ignore */
    }
    setBusy(false);
  }
  return (
    <div className={cx('helpfb', sent && 'is-sent')} aria-live="polite">
      {sent ? (
        <>
          <span className="helpfb__done" aria-hidden="true">
            <Icon name="check" size={16} />
          </span>
          <span>
            <strong>{t('help.thanksFeedback')}</strong>{' '}
            {sent === 'no' ? (
              <>
                {t('help.sorryDidntHelp')}{' '}<Link to={`/support/new?category=${article.category}`}>{t('help.askTeam')}</Link> {t('help.wellSortOut')}</>
            ) : (
              t('help.helpsUsImproveHelp')
            )}
          </span>
        </>
      ) : (
        <>
          <strong>{t('help.wasHelpful')}</strong>
          <span className="spacer" />
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void vote(true)}>
            {t('help.yes')}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void vote(false)}>
            {t('help.no')}
          </Button>
        </>
      )}
    </div>
  );
}
