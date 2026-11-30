import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { HELP_AUDIENCES, fillReply, type HelpArticle, type HelpArticleInput, type HelpAudience, type SavedReply, type SavedReplyInput, type SupportCategory } from '@starticks/shared';
import { SUPPORT_CATEGORIES } from '../i18n/shared';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Field, Icon, Input, Modal, Select, Skeleton, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, CUSTOMER_URL, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Markdown } from '../components/Markdown';
import { PageHead, SearchBox, TableSkeleton, useConfirm } from '../components/bits';
import { ago, dateTime } from '../lib';
import { RowMenu } from './Users';
import { t } from '../i18n';

const categoryLabel = (id?: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? t('helpCenter.anyCategory');
const AUDIENCE_LABEL: Record<HelpAudience, string> = { get everyone() { return t('helpCenter.everyone'); }, get attendees() { return t('helpCenter.attendees'); }, get organizers() { return t('common.organizers'); } };

function HelpNav() {
  return (
    <nav className="subnav" aria-label={t('helpCenter.helpCentreSections')}>
      <NavLink to="/help-center" end className={({ isActive }) => `subnav__link ${isActive ? 'active' : ''}`}>
        <Icon name="file" size={16} /> {' '}{t('helpCenter.articles')}
      </NavLink>
      <NavLink to="/help-center/replies" className="subnav__link">
        <Icon name="message" size={16} /> {' '}{t('common.savedReplies')}
      </NavLink>
    </nav>
  );
}

const toInput = (a: HelpArticle): HelpArticleInput => ({ title: a.title, body: a.body, category: a.category, audience: a.audience, published: a.published, position: a.position });

/* ================================================================ Articles */

export function HelpArticles() {
  const toast = useToast();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'published' | 'draft'>('all');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.helpArticles(), []);

  const counts = useMemo(() => {
    const d = data ?? [];
    return { all: d.length, published: d.filter((a) => a.published).length, draft: d.filter((a) => !a.published).length };
  }, [data]);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((a) => filter === 'all' || (filter === 'published' ? a.published : !a.published))
      .filter((a) => !term || `${a.title} ${a.slug} ${categoryLabel(a.category)}`.toLowerCase().includes(term))
      .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  }, [data, q, filter]);

  const save = async (a: HelpArticle, patch: Partial<HelpArticleInput>, msg: string) => {
    try {
      const next = await api.admin.updateHelpArticle(a.id, { ...toInput(a), ...patch });
      setData((data ?? []).map((x) => (x.id === a.id ? next : x)));
      toast(msg);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title={t('helpCenter.helpCentre')}
        sub={t('helpCenter.articlesCustomersOrganizersSee')}
        actions={
          <>
            <a className="btn btn--secondary btn--sm" href={`${CUSTOMER_URL}/help`} target="_blank" rel="noreferrer">
              <Icon name="external" size={16} /> {' '}{t('helpCenter.viewHelpCentre')}
            </a>
            <Link to="/help-center/new" className="btn btn--primary btn--sm">
              <Icon name="plus" size={16} /> {' '}{t('helpCenter.newArticle')}
            </Link>
          </>
        }
      />
      <HelpNav />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('helpCenter.filterArticles')}
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: t('common.all'), count: counts.all },
              { value: 'published', label: t('common.published'), count: counts.published },
              { value: 'draft', label: t('helpCenter.drafts'), count: counts.draft },
            ]}
          />
          <SearchBox label={t('helpCenter.searchArticles')} placeholder={t('helpCenter.searchTitleCategory')} value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('helpCenter.couldntLoadArticles')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="help"
            title={q || filter !== 'all' ? t('helpCenter.noArticlesMatch') : t('helpCenter.noArticles')}
            body={q || filter !== 'all' ? t('helpCenter.tryDifferentSearchFilter') : t('helpCenter.writeFirstAnswerCommon')}
            action={!q && filter === 'all' ? <Link to="/help-center/new" className="btn btn--primary">{t('helpCenter.newArticle')}</Link> : undefined}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th className="w-pos">{t('common.order')}</th>
                  <th>{t('helpCenter.title')}</th>
                  <th>{t('helpCenter.category')}</th>
                  <th>{t('helpCenter.audience')}</th>
                  <th>{t('common.published')}</th>
                  <th className="num">{t('helpCenter.helpful')}</th>
                  <th>{t('helpCenter.updated')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className={a.published ? '' : 'is-muted'}>
                    <td className="w-pos">
                      <PositionInput value={a.position} label={t('helpCenter.orderTitle', { title: a.title })} onSave={(position) => save(a, { position }, t('helpCenter.orderUpdated'))} />
                    </td>
                    <td>
                      <Link to={`/help-center/${a.id}`} className="cell-user__name rowlink">
                        {a.title}
                      </Link>
                      <div className="muted text-xs mono">{t('helpCenter.helpSlug', { slug: a.slug })}</div>
                    </td>
                    <td className="nowrap">{categoryLabel(a.category)}</td>
                    <td>{AUDIENCE_LABEL[a.audience]}</td>
                    <td>
                      <label className="switch switch--sm">
                        <input type="checkbox" checked={a.published} onChange={(e) => void save(a, { published: e.target.checked }, e.target.checked ? t('helpCenter.articlePublished') : t('helpCenter.articleUnpublished'))} aria-label={t('helpCenter.publishedTitle', { title: a.title })} />
                        <span className="switch__track" aria-hidden="true" />
                        <span className="sr-only">{a.published ? t('common.published') : t('common.draft')}</span>
                      </label>
                    </td>
                    <td className="num nowrap">
                      <Helpful yes={a.helpfulYes} no={a.helpfulNo} />
                    </td>
                    <td className="nowrap" title={dateTime(a.updatedAt)}>
                      {ago(a.updatedAt)}
                    </td>
                    <td className="actions-cell">
                      <RowMenu
                        label={t('helpCenter.actionsTitle', { title: a.title })}
                        items={[
                          { label: t('helpCenter.edit'), icon: 'edit', run: () => navigate(`/help-center/${a.id}`) },
                          ...(a.published ? [{ label: t('helpCenter.viewSite'), icon: 'external' as const, run: () => window.open(`${CUSTOMER_URL}/help/${a.slug}`, '_blank', 'noopener') }] : []),
                          {
                            label: t('helpCenter.delete'),
                            icon: 'trash',
                            danger: true,
                            run: () =>
                              confirm.ask({
                                title: t('helpCenter.deleteArticle'),
                                body: (
                                  <p>
                                    <strong>{a.title}</strong> {' '}{t('helpCenter.removedHelpCentreLinks')}
                                  </p>
                                ),
                                confirmLabel: t('helpCenter.deleteArticle2'),
                                danger: true,
                                run: async () => {
                                  await api.admin.deleteHelpArticle(a.id);
                                  setData((data ?? []).filter((x) => x.id !== a.id));
                                  toast(t('helpCenter.articleDeleted'));
                                },
                              }),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {confirm.node}
    </div>
  );
}

function Helpful({ yes, no }: { yes: number; no: number }) {
  const total = yes + no;
  if (!total) return <span className="muted">—</span>;
  return (
    <span className="helpful" title={t('helpCenter.yesFoundHelpfulNo', { yes, no })}>
      <span>👍 {yes}</span>
      <span>👎 {no}</span>
      <span className="helpful__pct">{Math.round((yes / total) * 100)}%</span>
    </span>
  );
}

function PositionInput({ value, label, onSave }: { value: number; label: string; onSave: (n: number) => Promise<void> }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Math.max(0, Math.min(1000, Math.round(Number(v))));
    if (Number.isNaN(n) || n === value) return setV(String(value));
    void onSave(n);
  };
  return (
    <input
      className="input input--sm posinput"
      type="number"
      min={0}
      max={1000}
      aria-label={label}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(String(value));
      }}
    />
  );
}

/* ================================================================== Editor */

const EMPTY: HelpArticleInput = { title: '', body: '', category: 'orders', audience: 'everyone', published: false, position: 100 };

export function HelpArticleEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error } = useAsync(() => (id ? api.admin.helpArticles().then((l) => l.find((a) => a.id === id) ?? null) : Promise.resolve(null)), [id]);
  const [form, setForm] = useState<HelpArticleInput>(EMPTY);
  const [base, setBase] = useState<string>(JSON.stringify(EMPTY));
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'write' | 'preview'>('write');

  useEffect(() => {
    if (data) {
      setForm(toInput(data));
      setBase(JSON.stringify(toInput(data)));
    }
  }, [data]);

  const dirty = JSON.stringify(form) !== base;
  const set = <K extends keyof HelpArticleInput>(k: K, v: HelpArticleInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const local: Record<string, string> = {};
    if (form.title.trim().length < 4) local.title = t('helpCenter.addTitle4Characters');
    if (form.body.trim().length < 20) local.body = t('helpCenter.writeArticle20Characters');
    setIssues(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const saved = isNew ? await api.admin.createHelpArticle(form) : await api.admin.updateHelpArticle(id!, form);
      setBase(JSON.stringify(toInput(saved)));
      setForm(toInput(saved));
      toast(isNew ? t('helpCenter.articleCreated') : t('helpCenter.articleSaved'));
      if (isNew) navigate(`/help-center/${saved.id}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.issues).length) setIssues(err.issues);
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  // Cmd/Ctrl+S saves.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (error) return <EmptyState icon="x" title={t('helpCenter.couldntLoadArticle')} body={errorMessage(error)} />;
  if (id && data === null) return <EmptyState icon="help" title={t('helpCenter.articleNotFound')} body={t('helpCenter.mayHaveBeenDeleted')} action={<Link to="/help-center" className="btn btn--primary">{t('helpCenter.backArticles')}</Link>} />;
  if (id && !data)
    return (
      <div className="stack">
        <Skeleton h={40} w="40%" />
        <Skeleton h={480} r={16} />
      </div>
    );

  return (
    <form className="stack content-page" style={{ '--gap': '20px' } as React.CSSProperties} onSubmit={submit} noValidate>
      <div>
        <Link to="/help-center" className="backlink">
          <Icon name="arrowLeft" size={16} /> {' '}{t('helpCenter.articles')}
        </Link>
      </div>
      <PageHead
        title={isNew ? t('helpCenter.newArticle') : form.title || t('helpCenter.untitledArticle')}
        sub={data ? t('helpCenter.lastSavedAgoHelp', { ago: ago(data.updatedAt), slug: data.slug }) : t('helpCenter.writeClearAnswerOne')}
        actions={
          !isNew && (
            <Button
              variant="ghost"
              size="sm"
              icon="trash"
              onClick={() =>
                confirm.ask({
                  title: t('helpCenter.deleteArticle'),
                  body: <p>{t('helpCenter.removedHelpCentreCant')}</p>,
                  confirmLabel: t('helpCenter.deleteArticle2'),
                  danger: true,
                  run: async () => {
                    await api.admin.deleteHelpArticle(id!);
                    toast(t('helpCenter.articleDeleted'));
                    navigate('/help-center');
                  },
                })
              }
            >
              {t('helpCenter.delete')}
            </Button>
          )
        }
      />

      <div className="editor">
        <section className="card card--pad stack editor__form" style={{ '--gap': '16px' } as React.CSSProperties} aria-label={t('helpCenter.article')}>
          <Field label={t('helpCenter.title')} error={issues.title} hint={`${form.title.length}/140`}>
            {(p) => <Input {...p} maxLength={140} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder={t('helpCenter.howDoIGet')} autoFocus={isNew} />}
          </Field>
          <div className="editor__meta">
            <Field label={t('helpCenter.category')} error={issues.category}>
              {(p) => (
                <Select {...p} value={form.category} onChange={(e) => set('category', e.target.value as SupportCategory)}>
                  {SUPPORT_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('helpCenter.audience')} error={issues.audience}>
              {(p) => (
                <Select {...p} value={form.audience} onChange={(e) => set('audience', e.target.value as HelpAudience)}>
                  {HELP_AUDIENCES.map((a) => (
                    <option key={a} value={a}>
                      {AUDIENCE_LABEL[a]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('common.order')} hint={t('helpCenter.lowerShowsFirst')} error={issues.position}>
              {(p) => <Input {...p} type="number" min={0} max={1000} value={form.position} onChange={(e) => set('position', Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))))} />}
            </Field>
          </div>

          <div className="editor__tabs">
            <span className="field__label" id="body-label">
              {t('helpCenter.body')}
            </span>
            <span className="spacer" />
            <div className="segtabs segtabs--inline editor__viewtoggle" role="tablist" aria-label={t('helpCenter.editorView')}>
              <button type="button" role="tab" aria-selected={view === 'write'} className="segtabs__tab" onClick={() => setView('write')}>
                {t('helpCenter.write')}
              </button>
              <button type="button" role="tab" aria-selected={view === 'preview'} className="segtabs__tab" onClick={() => setView('preview')}>
                {t('common.preview')}
              </button>
            </div>
          </div>
          <div className={`editor__body ${view === 'preview' ? 'is-preview' : ''}`}>
            <div className="field">
              <textarea
                className="input editor__textarea mono"
                aria-labelledby="body-label"
                aria-describedby="body-hint"
                aria-invalid={issues.body ? true : undefined}
                rows={18}
                maxLength={20000}
                value={form.body}
                onChange={(e) => set('body', e.target.value)}
                placeholder={t('helpCenter.startOneLineAnswer')}
              />
              {issues.body ? (
                <span className="field__error" role="alert">
                  {issues.body}
                </span>
              ) : (
                <span className="field__hint" id="body-hint">
                  {t('helpCenter.blankLineNewParagraph')}{' '}<code className="code">- </code> {' '}{t('helpCenter.bullets')}{' '}<code className="code">1. </code> {' '}{t('helpCenter.steps')}{' '}<code className="code">**bold**</code> ·{' '}
                  <code className="code">[text](https://…)</code>
                </span>
              )}
            </div>
            <div className="editor__preview" aria-label={t('common.preview')} aria-live="polite">
              <div className="editor__previewhead">
                <span className="cms__label" style={{ margin: 0 }}>
                  {t('common.preview')}
                </span>
                <span className="muted text-xs">
                  {categoryLabel(form.category)} · {AUDIENCE_LABEL[form.audience]}
                </span>
              </div>
              <article className="helpdoc">
                <h1>{form.title || <span className="muted">{t('helpCenter.untitledArticle')}</span>}</h1>
                {form.body.trim() ? <Markdown source={form.body} /> : <p className="muted">{t('helpCenter.articleAppearsHereType')}</p>}
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="savebar" role="region" aria-label={t('helpCenter.save')}>
        <label className="switch">
          <input type="checkbox" checked={form.published} onChange={(e) => set('published', e.target.checked)} />
          <span className="switch__track" aria-hidden="true" />
          <span>{form.published ? t('common.published') : t('common.draft')}</span>
        </label>
        <span className="muted text-sm savebar__status">{dirty ? t('helpCenter.unsavedChanges') : isNew ? '' : t('helpCenter.allChangesSaved')}</span>
        <span className="spacer" />
        <Link to="/help-center" className="btn btn--ghost">
          {dirty ? t('common.discard') : t('helpCenter.close')}
        </Link>
        <Button type="submit" variant="accent" loading={busy} disabled={!dirty && !isNew}>
          {isNew ? (form.published ? t('helpCenter.publishArticle') : t('helpCenter.saveDraft')) : t('helpCenter.saveChanges')}
        </Button>
      </div>
      {confirm.node}
    </form>
  );
}

/* ============================================================ Saved replies */

const PLACEHOLDERS = ['{{firstName}}', '{{name}}', '{{ref}}', '{{agent}}'];

export function SavedReplies() {
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<SavedReply | 'new' | null>(null);
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.savedReplies(), []);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !term || `${r.title} ${r.body} ${categoryLabel(r.category)}`.toLowerCase().includes(term)).sort((a, b) => a.title.localeCompare(b.title));
  }, [data, q]);
  const sample = { name: t('helpCenter.alexMorgan'), ref: 'ST-4K2Q9A', agent: user!.name };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title={t('helpCenter.helpCentre')}
        sub={t('helpCenter.savedRepliesTemplatesAgents')}
        actions={
          <Button size="sm" icon="plus" onClick={() => setEditing('new')}>
            {t('helpCenter.newSavedReply')}
          </Button>
        }
      />
      <HelpNav />
      <div className="card">
        <div className="toolbar">
          <div className="toolbar__summary">{data ? t('helpCenter.savedReplies', { count: data.length }) : ' '}</div>
          <SearchBox label={t('helpCenter.searchSavedReplies')} placeholder={t('helpCenter.searchTitleText')} value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton rows={4} />}
        {error && <EmptyState icon="x" title={t('helpCenter.couldntLoadSavedReplies')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState icon="message" title={q ? t('helpCenter.noSavedRepliesMatch') : t('helpCenter.noSavedReplies')} body={q ? t('helpCenter.tryDifferentSearch') : t('helpCenter.saveAnswersSendOften')} action={!q ? <Button onClick={() => setEditing('new')}>{t('helpCenter.newSavedReply')}</Button> : undefined} />
        )}
        {data && rows.length > 0 && (
          <ul className="replies">
            {rows.map((r) => (
              <li key={r.id} className="reply">
                <div className="reply__main">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="reply__title linkbtn" onClick={() => setEditing(r)}>
                      {r.title}
                    </button>
                    {r.category && <span className="tagchip">{categoryLabel(r.category)}</span>}
                  </div>
                  <p className="reply__body">{fillReply(r.body, sample)}</p>
                  <span className="muted text-xs">{t('helpCenter.updatedAgo', { ago: ago(r.updatedAt) })}</span>
                </div>
                <RowMenu
                  label={t('helpCenter.actionsTitle', { title: r.title })}
                  items={[
                    { label: t('helpCenter.edit'), icon: 'edit', run: () => setEditing(r) },
                    {
                      label: t('helpCenter.delete'),
                      icon: 'trash',
                      danger: true,
                      run: () =>
                        confirm.ask({
                          title: t('helpCenter.deleteSavedReply'),
                          body: (
                            <p>
                              <strong>{r.title}</strong> {' '}{t('helpCenter.noLongerAvailableSupport')}
                            </p>
                          ),
                          confirmLabel: t('helpCenter.delete'),
                          danger: true,
                          run: async () => {
                            await api.admin.deleteSavedReply(r.id);
                            setData((data ?? []).filter((x) => x.id !== r.id));
                            toast(t('helpCenter.savedReplyDeleted'));
                          },
                        }),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && (
        <ReplyEditor
          reply={editing === 'new' ? null : editing}
          sample={sample}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            setData(editing === 'new' ? [...(data ?? []), r] : (data ?? []).map((x) => (x.id === r.id ? r : x)));
            toast(editing === 'new' ? t('helpCenter.savedReplyCreated') : t('helpCenter.savedReplyUpdated'));
            setEditing(null);
          }}
        />
      )}
      {confirm.node}
    </div>
  );
}

function ReplyEditor({ reply, sample, onClose, onSaved }: { reply: SavedReply | null; sample: { name: string; ref: string; agent: string }; onClose: () => void; onSaved: (r: SavedReply) => void }) {
  const [form, setForm] = useState<SavedReplyInput>({ title: reply?.title ?? '', body: reply?.body ?? '', category: reply?.category });
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);

  const insert = (ph: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? form.body.length;
    const end = el?.selectionEnd ?? form.body.length;
    const body = form.body.slice(0, start) + ph + form.body.slice(end);
    setForm((f) => ({ ...f, body }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + ph.length, start + ph.length);
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (form.title.trim().length < 2) local.title = t('helpCenter.addTitle');
    if (form.body.trim().length < 2) local.body = t('helpCenter.writeReply');
    setIssues(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setError('');
    try {
      const body: SavedReplyInput = { title: form.title.trim(), body: form.body.trim(), ...(form.category ? { category: form.category } : {}) };
      onSaved(reply ? await api.admin.updateSavedReply(reply.id, body) : await api.admin.createSavedReply(body));
    } catch (err) {
      if (err instanceof ApiError) setIssues(err.issues);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={reply ? t('helpCenter.editSavedReply') : t('helpCenter.newSavedReply')}
      width={640}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="reply-form" loading={busy}>
            {reply ? t('helpCenter.saveChanges') : t('helpCenter.createSavedReply')}
          </Button>
        </div>
      }
    >
      <form id="reply-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="editor__meta editor__meta--2">
          <Field label={t('helpCenter.title')} error={issues.title}>
            {(p) => <Input {...p} maxLength={80} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder={t('helpCenter.refundTiming')} />}
          </Field>
          <Field label={t('helpCenter.category')} optional error={issues.category}>
            {(p) => (
              <Select {...p} value={form.category ?? ''} onChange={(e) => setForm((f) => ({ ...f, category: (e.target.value || undefined) as SupportCategory | undefined }))}>
                <option value="">{t('helpCenter.anyCategory')}</option>
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="reply-body">
            {t('helpCenter.reply')}
          </label>
          <textarea
            id="reply-body"
            ref={area}
            className="input"
            rows={7}
            maxLength={5000}
            value={form.body}
            aria-invalid={issues.body ? true : undefined}
            aria-describedby="reply-ph"
            onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            placeholder={'Hi {{firstName}},\n\nThanks for getting in touch about {{ref}}…\n\n{{agent}}'}
          />
          {issues.body && (
            <span className="field__error" role="alert">
              {issues.body}
            </span>
          )}
          <div className="phrow" id="reply-ph">
            <span className="muted text-xs">{t('helpCenter.insert')}</span>
            {PLACEHOLDERS.map((ph) => (
              <button key={ph} type="button" className="pick pick--mono" onClick={() => insert(ph)}>
                {ph}
              </button>
            ))}
          </div>
          <span className="field__hint">
            <code className="code">{'{{firstName}}'}</code> {' '}{t('helpCenter.and')}{' '}<code className="code">{'{{name}}'}</code> {' '}{t('helpCenter.customersName')}{' '}<code className="code">{'{{ref}}'}</code> {' '}{t('helpCenter.requestReference')}{' '}
            <code className="code">{'{{agent}}'}</code> {' '}{t('helpCenter.name')}
          </span>
        </div>
        <div>
          <div className="cms__label">{t('common.preview')}</div>
          <div className="reply-preview">{form.body.trim() ? fillReply(form.body, sample) : <span className="muted">{t('helpCenter.filledReplyAppearsHere')}</span>}</div>
        </div>
      </form>
    </Modal>
  );
}
