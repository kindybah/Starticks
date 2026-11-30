import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, cx } from '@starticks/ui';
import { COUNTRIES, CURRENCIES, countryFlag, countryName, currencyName, type LanguageId } from '@starticks/shared';
import { currentLanguage, locale, t } from '../i18n';

/** What `Field` hands its control. */
type FieldProps = { id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string };

interface Option {
  value: string;
  /** Text shown in the closed field. */
  label: string;
  /** Lower-cased, accent-free text searched by the filter. */
  search: string;
  code: string;
  lead?: ReactNode;
  body: ReactNode;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function rank(o: Option, q: string): number {
  if (o.code.toLowerCase() === q) return 0;
  const label = fold(o.label);
  if (label.startsWith(q)) return 1;
  if (o.search.split(/[\s,()·-]+/).some((w) => w.startsWith(q))) return 2;
  return o.search.includes(q) ? 3 : -1;
}

/**
 * Searchable single-choice list (WAI-ARIA combobox with a listbox popup): type to filter, ↑/↓ to move,
 * Enter to choose, Esc to close.
 */
function SearchSelect({ field, value, options, onChange, placeholder, disabled, label }: { field?: FieldProps; value: string; options: Option[]; onChange: (v: string) => void; placeholder: string; disabled?: boolean; label?: string }) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const selected = options.find((o) => o.value === value);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return options;
    return options
      .map((o, i) => ({ o, i, r: rank(o, q) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.o);
  }, [options, query]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const openList = () => {
    if (disabled) return;
    setOpen(true);
    setActive(Math.max(0, query ? 0 : options.findIndex((o) => o.value === value)));
  };
  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(-1);
  };
  const choose = (o: Option | undefined) => {
    if (!o) return;
    onChange(o.value);
    close();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      const n = shown.length;
      if (!n) return;
      setActive((a) => (e.key === 'ArrowDown' ? Math.min(n - 1, a + 1) : Math.max(0, a - 1)));
    } else if ((e.key === 'PageDown' || e.key === 'PageUp') && open) {
      e.preventDefault();
      setActive((a) => Math.max(0, Math.min(shown.length - 1, a + (e.key === 'PageDown' ? 8 : -8))));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        choose(shown[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    } else if (e.key === 'Tab') {
      if (open) close();
    }
  };

  const showLead = !!selected?.lead && (!open || !query);
  return (
    <div className={cx('ssel', open && 'is-open', showLead && 'has-lead')}>
      {showLead && (
        <span className="ssel__lead" aria-hidden="true">
          {selected!.lead}
        </span>
      )}
      <input
        {...field}
        ref={input}
        className="input ssel__input"
        role="combobox"
        aria-label={field?.id ? undefined : label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={open ? query : (selected?.label ?? '')}
        placeholder={open ? (selected?.label ?? placeholder) : placeholder}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
        onBlur={close}
      />
      {open && (
        <ul className="ssel__list" id={listId} role="listbox" aria-label={label}>
          {shown.length === 0 ? (
            <li className="ssel__empty" role="presentation">
              {t('money.noMatches', { query: query.trim() })}
            </li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={cx('ssel__opt', i === active && 'is-active')}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => choose(o)}
              >
                {o.lead && (
                  <span className="ssel__flag" aria-hidden="true">
                    {o.lead}
                  </span>
                )}
                <span className="ssel__body">{o.body}</span>
                {o.value === value && <Icon name="check" size={16} className="ssel__check" />}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

const countryOptions = (lang: LanguageId): Option[] =>
  COUNTRIES.map((c) => {
    const name = countryName(c.code, lang);
    return { value: c.code, code: c.code, label: name, search: fold(`${name} ${c.name} ${c.code}`), lead: countryFlag(c.code), body: name };
  }).sort((a, b) => a.label.localeCompare(b.label, locale()));

const currencyOptions = (lang: LanguageId): Option[] =>
  CURRENCIES.map((c) => {
    const name = currencyName(c.code, lang);
    return {
      value: c.code,
      code: c.code,
      label: `${c.code} · ${name}${c.symbol ? ` (${c.symbol})` : ''}`,
      search: fold(`${c.code} ${name} ${c.name} ${c.symbol ?? ''}`),
      body: (
        <>
          <strong className="ssel__code">{c.code}</strong>
          <span className="truncate">{name}</span>
          {c.symbol && <span className="muted">{c.symbol}</span>}
          {!c.stripe && <span className="ssel__tag">{t('money.freeOnly')}</span>}
        </>
      ),
    };
  });

/** Searchable country list: flag and localized name. */
export function CountryPicker({ field, value, onChange, disabled }: { field?: FieldProps; value: string; onChange: (code: string) => void; disabled?: boolean }) {
  const lang = currentLanguage();
  const options = useMemo(() => countryOptions(lang), [lang]);
  return <SearchSelect field={field} value={value} options={options} onChange={onChange} disabled={disabled} placeholder={t('money.searchCountry')} label={t('money.country')} />;
}

/** Searchable currency list: code, localized name and symbol (popular currencies first). */
export function CurrencyPicker({ field, value, onChange, disabled }: { field?: FieldProps; value: string; onChange: (code: string) => void; disabled?: boolean }) {
  const lang = currentLanguage();
  const options = useMemo(() => currencyOptions(lang), [lang]);
  return <SearchSelect field={field} value={value} options={options} onChange={onChange} disabled={disabled} placeholder={t('money.searchCurrency')} label={t('money.currency')} />;
}
