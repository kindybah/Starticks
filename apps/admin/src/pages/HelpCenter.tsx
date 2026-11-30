import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { HELP_AUDIENCES, SUPPORT_CATEGORIES, fillReply, type HelpArticle, type HelpArticleInput, type HelpAudience, type SavedReply, type SavedReplyInput, type SupportCategory } from '@starticks/shared';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Field, Icon, Input, Modal, Select, Skeleton, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, CUSTOMER_URL, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Markdown } from '../components/Markdown';
import { PageHead, SearchBox, TableSkeleton, useConfirm } from '../components/bits';
import { ago, dateTime } from '../lib';
import { RowMenu } from './Users';

const categoryLabel = (id?: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? 'Any category';
const AUDIENCE_LABEL: Record<HelpAudience, string> = { everyone: 'Everyone', attendees: 'Attendees', organizers: 'Organizers' };

function HelpNav() {
  return (
    <nav className="subnav" aria-label="Help centre sections">
      <NavLink to="/help-center" end className={({ isActive }) => `subnav__link ${isActive ? 'active' : ''}`}>
        <Icon name="file" size={16} /> Articles
      </NavLink>
      <NavLink to="/help-center/replies" className="subnav__link">
        <Icon name="message" size={16} /> Saved replies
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
        title="Help centre"
        sub="Articles customers and organizers see in the help centre, and the saved replies your team uses in support."
        actions={
          <>
            <a className="btn btn--secondary btn--sm" href={`${CUSTOMER_URL}/help`} target="_blank" rel="noreferrer">
              <Icon name="external" size={16} /> View help centre
            </a>
            <Link to="/help-center/new" className="btn btn--primary btn--sm">
              <Icon name="plus" size={16} /> New article
            </Link>
          </>
        }
      />
      <HelpNav />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter articles"
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'published', label: 'Published', count: counts.published },
              { value: 'draft', label: 'Drafts', count: counts.draft },
            ]}
          />
          <SearchBox label="Search articles" placeholder="Search title or category" value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load articles" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="help"
            title={q || filter !== 'all' ? 'No articles match' : 'No articles yet'}
            body={q || filter !== 'all' ? 'Try a different search or filter.' : 'Write the first answer to a common question.'}
            action={!q && filter === 'all' ? <Link to="/help-center/new" className="btn btn--primary">New article</Link> : undefined}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th className="w-pos">Order</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Audience</th>
                  <th>Published</th>
                  <th className="num">Helpful</th>
                  <th>Updated</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className={a.published ? '' : 'is-muted'}>
                    <td className="w-pos">
                      <PositionInput value={a.position} label={`Order of ${a.title}`} onSave={(position) => save(a, { position }, 'Order updated')} />
                    </td>
                    <td>
                      <Link to={`/help-center/${a.id}`} className="cell-user__name rowlink">
                        {a.title}
                      </Link>
                      <div className="muted text-xs mono">/help/{a.slug}</div>
                    </td>
                    <td className="nowrap">{categoryLabel(a.category)}</td>
                    <td>{AUDIENCE_LABEL[a.audience]}</td>
                    <td>
                      <label className="switch switch--sm">
                        <input type="checkbox" checked={a.published} onChange={(e) => void save(a, { published: e.target.checked }, e.target.checked ? 'Article published' : 'Article unpublished')} aria-label={`Published: ${a.title}`} />
                        <span className="switch__track" aria-hidden="true" />
                        <span className="sr-only">{a.published ? 'Published' : 'Draft'}</span>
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
                        label={`Actions for ${a.title}`}
                        items={[
                          { label: 'Edit', icon: 'edit', run: () => navigate(`/help-center/${a.id}`) },
                          ...(a.published ? [{ label: 'View on site', icon: 'external' as const, run: () => window.open(`${CUSTOMER_URL}/help/${a.slug}`, '_blank', 'noopener') }] : []),
                          {
                            label: 'Delete',
                            icon: 'trash',
                            danger: true,
                            run: () =>
                              confirm.ask({
                                title: 'Delete this article?',
                                body: (
                                  <p>
                                    <strong>{a.title}</strong> will be removed from the help centre. Links to it will stop working. This can’t be undone.
                                  </p>
                                ),
                                confirmLabel: 'Delete article',
                                danger: true,
                                run: async () => {
                                  await api.admin.deleteHelpArticle(a.id);
                                  setData((data ?? []).filter((x) => x.id !== a.id));
                                  toast('Article deleted');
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
    <span className="helpful" title={`${yes} found it helpful, ${no} didn’t`}>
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
    if (form.title.trim().length < 4) local.title = 'Add a title (4+ characters)';
    if (form.body.trim().length < 20) local.body = 'Write the article (20+ characters)';
    setIssues(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const saved = isNew ? await api.admin.createHelpArticle(form) : await api.admin.updateHelpArticle(id!, form);
      setBase(JSON.stringify(toInput(saved)));
      setForm(toInput(saved));
      toast(isNew ? 'Article created' : 'Article saved');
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

  if (error) return <EmptyState icon="x" title="Couldn’t load this article" body={errorMessage(error)} />;
  if (id && data === null) return <EmptyState icon="help" title="Article not found" body="It may have been deleted." action={<Link to="/help-center" className="btn btn--primary">Back to articles</Link>} />;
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
          <Icon name="arrowLeft" size={16} /> Articles
        </Link>
      </div>
      <PageHead
        title={isNew ? 'New article' : form.title || 'Untitled article'}
        sub={data ? `Last saved ${ago(data.updatedAt)} · /help/${data.slug}` : 'Write a clear answer to one question. You can save it as a draft first.'}
        actions={
          !isNew && (
            <Button
              variant="ghost"
              size="sm"
              icon="trash"
              onClick={() =>
                confirm.ask({
                  title: 'Delete this article?',
                  body: <p>It will be removed from the help centre. This can’t be undone.</p>,
                  confirmLabel: 'Delete article',
                  danger: true,
                  run: async () => {
                    await api.admin.deleteHelpArticle(id!);
                    toast('Article deleted');
                    navigate('/help-center');
                  },
                })
              }
            >
              Delete
            </Button>
          )
        }
      />

      <div className="editor">
        <section className="card card--pad stack editor__form" style={{ '--gap': '16px' } as React.CSSProperties} aria-label="Article">
          <Field label="Title" error={issues.title} hint={`${form.title.length}/140`}>
            {(p) => <Input {...p} maxLength={140} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="How do I get a refund?" autoFocus={isNew} />}
          </Field>
          <div className="editor__meta">
            <Field label="Category" error={issues.category}>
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
            <Field label="Audience" error={issues.audience}>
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
            <Field label="Order" hint="Lower shows first" error={issues.position}>
              {(p) => <Input {...p} type="number" min={0} max={1000} value={form.position} onChange={(e) => set('position', Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))))} />}
            </Field>
          </div>

          <div className="editor__tabs">
            <span className="field__label" id="body-label">
              Body
            </span>
            <span className="spacer" />
            <div className="segtabs segtabs--inline editor__viewtoggle" role="tablist" aria-label="Editor view">
              <button type="button" role="tab" aria-selected={view === 'write'} className="segtabs__tab" onClick={() => setView('write')}>
                Write
              </button>
              <button type="button" role="tab" aria-selected={view === 'preview'} className="segtabs__tab" onClick={() => setView('preview')}>
                Preview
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
                placeholder={'Start with a one-line answer.\n\n1. First step\n2. Second step\n\n- A tip\n- **Important** detail\n\nStill stuck? [Contact support](https://starticks.com/support).'}
              />
              {issues.body ? (
                <span className="field__error" role="alert">
                  {issues.body}
                </span>
              ) : (
                <span className="field__hint" id="body-hint">
                  Blank line = new paragraph · <code className="code">- </code> bullets · <code className="code">1. </code> steps · <code className="code">**bold**</code> ·{' '}
                  <code className="code">[text](https://…)</code>
                </span>
              )}
            </div>
            <div className="editor__preview" aria-label="Preview" aria-live="polite">
              <div className="editor__previewhead">
                <span className="cms__label" style={{ margin: 0 }}>
                  Preview
                </span>
                <span className="muted text-xs">
                  {categoryLabel(form.category)} · {AUDIENCE_LABEL[form.audience]}
                </span>
              </div>
              <article className="helpdoc">
                <h1>{form.title || <span className="muted">Untitled article</span>}</h1>
                {form.body.trim() ? <Markdown source={form.body} /> : <p className="muted">Your article appears here as you type.</p>}
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="savebar" role="region" aria-label="Save">
        <label className="switch">
          <input type="checkbox" checked={form.published} onChange={(e) => set('published', e.target.checked)} />
          <span className="switch__track" aria-hidden="true" />
          <span>{form.published ? 'Published' : 'Draft'}</span>
        </label>
        <span className="muted text-sm savebar__status">{dirty ? 'Unsaved changes' : isNew ? '' : 'All changes saved'}</span>
        <span className="spacer" />
        <Link to="/help-center" className="btn btn--ghost">
          {dirty ? 'Discard' : 'Close'}
        </Link>
        <Button type="submit" variant="accent" loading={busy} disabled={!dirty && !isNew}>
          {isNew ? (form.published ? 'Publish article' : 'Save draft') : 'Save changes'}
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
  const sample = { name: 'Alex Morgan', ref: 'ST-4K2Q9A', agent: user!.name };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title="Help centre"
        sub="Saved replies are templates agents can insert in the support console."
        actions={
          <Button size="sm" icon="plus" onClick={() => setEditing('new')}>
            New saved reply
          </Button>
        }
      />
      <HelpNav />
      <div className="card">
        <div className="toolbar">
          <div className="toolbar__summary">{data ? `${data.length} saved repl${data.length === 1 ? 'y' : 'ies'}` : ' '}</div>
          <SearchBox label="Search saved replies" placeholder="Search title or text" value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton rows={4} />}
        {error && <EmptyState icon="x" title="Couldn’t load saved replies" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState icon="message" title={q ? 'No saved replies match' : 'No saved replies yet'} body={q ? 'Try a different search.' : 'Save answers you send often.'} action={!q ? <Button onClick={() => setEditing('new')}>New saved reply</Button> : undefined} />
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
                  <span className="muted text-xs">Updated {ago(r.updatedAt)}</span>
                </div>
                <RowMenu
                  label={`Actions for ${r.title}`}
                  items={[
                    { label: 'Edit', icon: 'edit', run: () => setEditing(r) },
                    {
                      label: 'Delete',
                      icon: 'trash',
                      danger: true,
                      run: () =>
                        confirm.ask({
                          title: 'Delete this saved reply?',
                          body: (
                            <p>
                              <strong>{r.title}</strong> will no longer be available in the support console.
                            </p>
                          ),
                          confirmLabel: 'Delete',
                          danger: true,
                          run: async () => {
                            await api.admin.deleteSavedReply(r.id);
                            setData((data ?? []).filter((x) => x.id !== r.id));
                            toast('Saved reply deleted');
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
            toast(editing === 'new' ? 'Saved reply created' : 'Saved reply updated');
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
    if (form.title.trim().length < 2) local.title = 'Add a title';
    if (form.body.trim().length < 2) local.body = 'Write the reply';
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
      title={reply ? 'Edit saved reply' : 'New saved reply'}
      width={640}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="reply-form" loading={busy}>
            {reply ? 'Save changes' : 'Create saved reply'}
          </Button>
        </div>
      }
    >
      <form id="reply-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="editor__meta editor__meta--2">
          <Field label="Title" error={issues.title}>
            {(p) => <Input {...p} maxLength={80} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Refund timing" />}
          </Field>
          <Field label="Category" optional error={issues.category}>
            {(p) => (
              <Select {...p} value={form.category ?? ''} onChange={(e) => setForm((f) => ({ ...f, category: (e.target.value || undefined) as SupportCategory | undefined }))}>
                <option value="">Any category</option>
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
            Reply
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
            <span className="muted text-xs">Insert:</span>
            {PLACEHOLDERS.map((ph) => (
              <button key={ph} type="button" className="pick pick--mono" onClick={() => insert(ph)}>
                {ph}
              </button>
            ))}
          </div>
          <span className="field__hint">
            <code className="code">{'{{firstName}}'}</code> and <code className="code">{'{{name}}'}</code> are the customer’s name, <code className="code">{'{{ref}}'}</code> the request reference,{' '}
            <code className="code">{'{{agent}}'}</code> your name.
          </span>
        </div>
        <div>
          <div className="cms__label">Preview</div>
          <div className="reply-preview">{form.body.trim() ? fillReply(form.body, sample) : <span className="muted">The filled-in reply appears here.</span>}</div>
        </div>
      </form>
    </Modal>
  );
}
