import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SUPPORT_CATEGORIES, type HelpArticle } from '@starticks/shared';
import { supportTopicName } from '../i18n';
import { Button, EmptyState, Icon, PageSpinner, Skeleton, buttonClass, useAsync, useI18n, useT } from '@starticks/ui';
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

function HelpSearch({ initial = '', autoFocus }: { initial?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const t = useT();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(q.trim() ? `/help?q=${encodeURIComponent(q.trim())}` : '/help');
  };
  return (
    <form role="search" className="help-search" onSubmit={submit}>
      <label className="sr-only" htmlFor="help-q">
        {t('help.searchLabel')}
      </label>
      <Icon name="search" size={20} />
      <input id="help-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('help.searchPlaceholder')} autoFocus={autoFocus} />
      <Button type="submit">{t('search.submit')}</Button>
    </form>
  );
}

function ContactCta() {
  const t = useT();
  return (
    <section className="help-cta" aria-labelledby="help-cta-h">
      <span className="help-cta__icon" aria-hidden="true">
        <Icon name="message" size={24} />
      </span>
      <div>
        <h2 id="help-cta-h">{t('help.stillNeed')}</h2>
        <p className="text-sm">{t('help.stillNeedBody')}</p>
      </div>
      <span className="spacer" />
      <Link to="/support/new" className={buttonClass('accent')}>
        {t('nav.contactSupport')}
      </Link>
    </section>
  );
}

export function HelpHome() {
  const [params] = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const res = useAsync(() => api.help({ audience: 'attendees', q: q || undefined }), [q]);
  const t = useT();

  useEffect(() => {
    document.title = `${t('nav.helpCentre')} · Starticks`;
  }, [t]);

  const groups = useMemo(() => {
    const list = res.data ?? [];
    return SUPPORT_CATEGORIES.map((c) => ({ ...c, items: list.filter((a) => a.category === c.id) })).filter((g) => g.items.length);
  }, [res.data]);

  return (
    <>
      <section className="help-hero">
        <div className="container help-hero__inner">
          <p className="eyebrow help-hero__eyebrow">{t('nav.helpCentre')}</p>
          <h1>{t('help.title')}</h1>
          <HelpSearch initial={q} />
          {!q && (
            <div className="help-hero__quick text-sm">
              <span>{t('home.popular')}</span>
              <Link to="/help/where-are-my-tickets">{t('help.q.tickets')}</Link>
              <Link to="/help/how-do-refunds-work">{t('help.q.refundsShort')}</Link>
              <Link to="/help/reset-your-password">{t('help.q.resetShort')}</Link>
            </div>
          )}
        </div>
      </section>

      <div className="container page help-body">
        {q && (
          <div className="help-results-head">
            <h2>
              {res.loading ? t('common.searching') : t('help.results', { count: res.data?.length ?? 0, q })}
            </h2>
            <Link to="/help" className="see-all">
              {t('help.clear')}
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
          <EmptyState icon="x" title={t('help.loadError')} body={res.error.message} action={<Button variant="secondary" onClick={res.reload}>{t('common.tryAgain')}</Button>} />
        ) : !groups.length ? (
          <EmptyState icon="search" title={t('help.empty')} body={t('help.emptyBody')} action={<Link to="/support/new" className={buttonClass('primary')}>{t('nav.contactSupport')}</Link>} />
        ) : q ? (
          <ul className="help-results">
            {(res.data ?? []).map((a) => (
              <li key={a.id}>
                <Link to={`/help/${a.slug}`} className="help-result card">
                  <span className="text-xs help-result__cat">{supportTopicName(t, a.category)}</span>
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
                  <h2 id={`hg-${g.id}`}>{supportTopicName(t, g.id)}</h2>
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
  const t = useT();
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
            <strong>{t('help.thanks')}</strong>{' '}
            {answer === 'no' && (
              <span className="muted">
                {t('help.sorry')} <Link to={`/support/new?topic=${article.category}&article=${encodeURIComponent(article.title)}`}>{t('help.askTeam')}</Link> {t('help.sortOut')}
              </span>
            )}
          </p>
        </>
      ) : (
        <>
          <strong id="fb-q">{t('help.helpful')}</strong>
          <div className="row" role="group" aria-labelledby="fb-q">
            <Button variant="secondary" size="sm" onClick={() => send(true)}>
              {t('common.yes')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => send(false)}>
              {t('common.no')}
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
  const { t, locale } = useI18n();

  useEffect(() => {
    if (a) document.title = `${a.title} · ${t('nav.help')} · Starticks`;
  }, [a, t]);

  if (res.loading && !res.data) return <PageSpinner />;
  if (res.error || !a)
    return (
      <div className="container page">
        <EmptyState
          icon="help"
          title={t('help.notFound')}
          body={t('help.notFoundBody')}
          action={
            <Link to="/help" className={buttonClass('primary')}>
              {t('help.goTo')}
            </Link>
          }
        />
      </div>
    );

  const related = (all.data ?? []).filter((x) => x.category === a.category && x.id !== a.id).slice(0, 4);
  const updated = new Date(a.updatedAt).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <div className="container page help-article">
      <nav className="crumbs text-sm" aria-label={t('help.breadcrumb')}>
        <Link to="/help">{t('nav.helpCentre')}</Link>
        <Icon name="chevronRight" size={14} />
        <span>{supportTopicName(t, a.category)}</span>
      </nav>
      <div className="help-article__layout">
        <article className="help-article__main">
          <h1 className="help-article__title">{a.title}</h1>
          <p className="text-sm muted">{t('help.updated', { date: updated })}</p>
          <Markdown source={a.body} className="md help-article__body" />
          <Feedback article={a} />
        </article>
        <aside className="help-article__side">
          {related.length > 0 && (
            <nav className="card card--pad" aria-labelledby="rel-h">
              <h2 id="rel-h" className="help-side__title">
                {t('help.moreIn', { topic: supportTopicName(t, a.category) })}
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
            <strong>{t('help.cantFind')}</strong>
            <p className="text-sm muted">{t('help.cantFindBody')}</p>
            <Link to={`/support/new?topic=${a.category}`} className={buttonClass('primary', 'md', { block: true })}>
              {t('nav.contactSupport')}
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
