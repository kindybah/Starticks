import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { ALLOWED_DOC_TYPES, MAX_DOC_BYTES, type DocRef } from '@starticks/shared';
import { Button, Icon, cx } from '@starticks/ui';
import { api } from '../api';
import { formatBytes } from '../lib';
import { t } from '../i18n';

const EXT_TYPES: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

/** Checks a file before uploading. Returns the file to send (with a content type) or an error message. */
export function checkDoc(file: File): { file: File } | { error: string } {
  let type = file.type;
  if (!type) type = EXT_TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? '';
  if (!ALLOWED_DOC_TYPES[type]) return { error: t('docSlot.fileTypeIsntSupported') };
  if (file.size > MAX_DOC_BYTES) return { error: t('docSlot.fileBytesUploadOne', { bytes: formatBytes(file.size) }) };
  if (file.size === 0) return { error: t('docSlot.fileEmptyChooseAnother') };
  return { file: type === file.type ? file : new File([file], file.name, { type }) };
}

/**
 * One verification document: drag and drop or browse, with an uploading state, then a thumbnail (images) or a
 * PDF tile with the file name, size, and replace / remove.
 */
export function DocSlot({
  label,
  required,
  hint,
  value,
  preview,
  error,
  onChange,
}: {
  label: string;
  required: boolean;
  hint?: string;
  value?: DocRef;
  /** Local object URL for an image picked in this session (uploaded docs are private, so we can't load them back). */
  preview?: string;
  error?: string;
  onChange: (ref: DocRef | undefined, preview?: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState<{ name: string; size: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState('');
  const [thumbFailed, setThumbFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  useEffect(() => setThumbFailed(false), [preview]);

  // The upload goes straight to storage in one request, so we ease a bar towards 90% until it finishes.
  useEffect(() => {
    if (!uploading) return;
    setProgress(8);
    const t = window.setInterval(() => setProgress((p) => Math.min(90, p + (90 - p) * 0.18)), 160);
    return () => window.clearInterval(t);
  }, [uploading]);

  async function upload(f?: File) {
    if (!f || uploading) return;
    const checked = checkDoc(f);
    if ('error' in checked) return setErr(checked.error);
    setErr('');
    setUploading({ name: f.name, size: f.size });
    try {
      const ref = await api.organizer.uploadVerificationDoc(checked.file);
      if (!live.current) return;
      setProgress(100);
      const url = checked.file.type.startsWith('image/') ? URL.createObjectURL(checked.file) : undefined;
      onChange(ref, url);
    } catch (e) {
      if (live.current) setErr(e instanceof Error ? e.message : t('common.uploadFailedTryAgain'));
    } finally {
      if (live.current) setUploading(null);
      if (input.current) input.current.value = '';
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void upload(e.dataTransfer.files[0]);
  };
  const dragProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDrag(true);
    },
    onDragLeave: () => setDrag(false),
    onDrop,
  };
  const shownError = err || error;
  const isPdf = value?.contentType === 'application/pdf';
  const ext = value ? (ALLOWED_DOC_TYPES[value.contentType] ?? 'file').toUpperCase() : '';

  return (
    <div className={cx('docslot', shownError && 'has-error')} {...(value && !uploading ? dragProps : {})}>
      <div className="docslot__head">
        <span className="docslot__label" id={`${id}-label`}>
          {label}
        </span>
        {required ? <span className="docslot__req">{t('docSlot.required')}</span> : <span className="docslot__opt">{t('docSlot.optional')}</span>}
      </div>
      {hint && <p className="docslot__hint">{hint}</p>}

      {uploading ? (
        <div className="docfile docfile--busy" aria-live="polite">
          <span className="docfile__thumb docfile__thumb--icon" aria-hidden="true">
            <span className="spinner" />
          </span>
          <span className="docfile__main">
            <strong className="truncate">{uploading.name}</strong>
            <span className="docfile__bar" role="progressbar" aria-label={t('docSlot.uploadingName', { name: uploading.name })} aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${progress}%` }} />
            </span>
            <span className="text-xs muted">{t('docSlot.uploadingBytes', { bytes: formatBytes(uploading.size) })}</span>
          </span>
        </div>
      ) : value ? (
        <div className={cx('docfile', drag && 'is-drag')}>
          {preview && !thumbFailed ? (
            <img className="docfile__thumb" src={preview} alt="" onError={() => setThumbFailed(true)} />
          ) : (
            <span className={cx('docfile__thumb docfile__thumb--icon', isPdf && 'is-pdf')} aria-hidden="true">
              <Icon name={isPdf ? 'file' : 'image'} size={22} />
              <span className="docfile__ext">{ext}</span>
            </span>
          )}
          <span className="docfile__main">
            <strong className="truncate" title={value.name}>
              {value.name}
            </strong>
            <span className="text-xs muted">
              {ext} · {formatBytes(value.size)}
            </span>
            <span className="docfile__ok">
              <Icon name="check" size={14} /> {t('docSlot.uploaded')}
            </span>
          </span>
          <span className="docfile__actions">
            <Button size="sm" variant="secondary" icon="upload" onClick={() => input.current?.click()} aria-label={t('docSlot.replaceLabel', { label })}>
              <span className="hide-sm">{t('common.replace')}</span>
            </Button>
            <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange(undefined)} aria-label={t('docSlot.removeLabel', { label })}>
              <span className="hide-sm">{t('common.remove')}</span>
            </Button>
          </span>
        </div>
      ) : (
        <button
          type="button"
          className={cx('docdrop', drag && 'is-drag', shownError && 'is-error')}
          onClick={() => input.current?.click()}
          aria-describedby={shownError ? `${id}-err` : undefined}
          aria-labelledby={`${id}-label ${id}-cta`}
          {...dragProps}
        >
          <span className="docdrop__icon" aria-hidden="true">
            <Icon name="upload" size={20} />
          </span>
          <span className="docdrop__text">
            <strong id={`${id}-cta`}>
              {t('docSlot.dragDrop')}{' '}<span className="docdrop__browse">{t('docSlot.browse')}</span>
            </strong>
            <span className="text-xs muted">{t('docSlot.pdfJpgPngUp')}</span>
          </span>
        </button>
      )}
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      {shownError && (
        <span className="field__error" id={`${id}-err`} role="alert">
          {shownError}
        </span>
      )}
    </div>
  );
}
