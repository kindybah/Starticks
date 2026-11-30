import { ENTITY_TYPES, VerificationInput, type DocRef, type EntityType, type OrganizerVerificationView, type User, type VerificationDocType } from '@starticks/shared';
import { VERIFICATION_DOC_TYPES } from '../i18n/shared';
import { t as tr } from '../i18n';

export const VSTEPS = [
  { id: 'business', get label() { return tr('verificationModel.business'); }, get hint() { return tr('verificationModel.legalDetails'); } },
  { id: 'contact', get label() { return tr('verificationModel.contact'); }, get hint() { return tr('verificationModel.personCharge'); } },
  { id: 'documents', get label() { return tr('verificationModel.documents'); }, get hint() { return tr('verificationModel.idFormation'); } },
  { id: 'review', get label() { return tr('verificationModel.review'); }, get hint() { return tr('verificationModel.checkSubmit'); } },
] as const;
export type VStep = (typeof VSTEPS)[number]['id'];

export interface VForm {
  business: {
    legalName: string;
    dba: string;
    entityType: EntityType | '';
    ein: string;
    formationState: string;
    formationDate: string;
    address: { line1: string; line2: string; city: string; state: string; postalCode: string; country: string };
    phone: string;
    email: string;
    website: string;
    description: string;
  };
  contact: { fullName: string; title: string; email: string; phone: string; dateOfBirth: string };
  documents: Partial<Record<VerificationDocType, DocRef>>;
  attest: boolean;
}

export function blankForm(user?: Pick<User, 'name' | 'email'>): VForm {
  return {
    business: {
      legalName: '',
      dba: '',
      entityType: '',
      ein: '',
      formationState: '',
      formationDate: '',
      address: { line1: '', line2: '', city: '', state: '', postalCode: '', country: tr('verificationModel.unitedStates') },
      phone: '',
      email: user?.email ?? '',
      website: '',
      description: '',
    },
    contact: { fullName: user?.name ?? '', title: '', email: user?.email ?? '', phone: '', dateOfBirth: '' },
    documents: {},
    attest: false,
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Restores a saved draft (or a rejected submission) on top of a blank form. */
export function fromView(v: OrganizerVerificationView, user?: Pick<User, 'name' | 'email'>): VForm {
  const f = blankForm(user);
  const b = (v.business ?? {}) as Record<string, unknown>;
  const a = (b.address ?? {}) as Record<string, unknown>;
  const c = (v.contact ?? {}) as Record<string, unknown>;
  const pick = <T extends Record<string, string>>(base: T, src: Record<string, unknown>): T => {
    const out = { ...base };
    for (const k of Object.keys(base) as (keyof T)[]) if (typeof src[k as string] === 'string') out[k] = src[k as string] as T[keyof T];
    return out;
  };
  const { address: _a, ...bizBase } = f.business;
  const biz = pick(bizBase as unknown as Record<string, string>, b) as unknown as Omit<VForm['business'], 'address'>;
  // A masked EIN (••-•••6789) can't be resubmitted: ask for it again.
  if (/[•*]/.test(biz.ein)) biz.ein = '';
  if (!ENTITY_TYPES.some((e) => e.id === biz.entityType)) biz.entityType = '';
  return {
    business: { ...biz, address: pick(f.business.address, a) },
    contact: pick(f.contact, c),
    documents: { ...(v.documents ?? {}) },
    attest: false,
  };
}

/** True when the draft has anything the organizer typed (beyond what we prefill). */
export function hasProgress(v: OrganizerVerificationView): boolean {
  const b = (v.business ?? {}) as Record<string, unknown>;
  return !!(str(b.legalName) || str(b.entityType) || str(b.ein) || Object.keys(v.documents ?? {}).length || str((v.contact as Record<string, unknown> | undefined)?.title));
}

/** What autosave sends. Removed documents go as null so the server forgets them. */
export function toDraft(f: VForm) {
  const documents: Record<string, DocRef | null> = {};
  for (const t of VERIFICATION_DOC_TYPES) {
    const d = f.documents[t.id];
    documents[t.id] = d ? { key: d.key, name: d.name, contentType: d.contentType, size: d.size } : null;
  }
  return { business: f.business as unknown as Record<string, unknown>, contact: f.contact as unknown as Record<string, unknown>, documents };
}

export function toPayload(f: VForm) {
  const docs: Record<string, DocRef> = {};
  for (const [k, d] of Object.entries(f.documents)) if (d) docs[k] = { key: d.key, name: d.name, contentType: d.contentType, size: d.size };
  return { business: { ...f.business, ein: f.business.ein.trim() }, contact: f.contact, documents: docs, attest: f.attest };
}

const DOC_MESSAGES: Record<string, string> = {
  get governmentIdFront() { return tr('verificationModel.uploadFrontGovernmentIssued'); },
  get formationDocument() { return tr('verificationModel.uploadBusinessFormationDocument'); },
};

/** All client-side problems, keyed like the server's `issues` (business.ein, documents.governmentIdFront, …). */
export function validateForm(f: VForm): Record<string, string> {
  const r = VerificationInput.safeParse(toPayload(f));
  const issues: Record<string, string> = {};
  if (!r.success)
    for (const i of r.error.issues) {
      const key = i.path.join('.');
      if (issues[key]) continue;
      if (key === 'business.entityType') issues[key] = tr('verificationModel.chooseBusinessType');
      else if (key.startsWith('documents.')) issues[key] = DOC_MESSAGES[key.slice(10)] ?? tr('verificationModel.uploadDocument');
      else if (key === 'attest') issues[key] = tr('verificationModel.confirmInformationAccurateSubmit');
      else if (key === 'contact.dateOfBirth' && !f.contact.dateOfBirth) issues[key] = tr('verificationModel.enterTheirDateBirth');
      else issues[key] = i.message;
    }
  // Sole proprietors can leave the EIN blank; everyone else needs one.
  if (f.business.entityType && f.business.entityType !== 'sole_proprietor' && !f.business.ein.trim() && !issues['business.ein'])
    issues['business.ein'] = tr('verificationModel.enter9DigitEin');
  if (f.contact.dateOfBirth && !issues['contact.dateOfBirth']) {
    const t = Date.parse(f.contact.dateOfBirth);
    if (Number.isNaN(t) || t > Date.now() - 18 * 365.25 * 86_400_000) issues['contact.dateOfBirth'] = tr('verificationModel.personContactMust18');
  }
  if (f.business.formationDate && Date.parse(f.business.formationDate) > Date.now() && !issues['business.formationDate'])
    issues['business.formationDate'] = tr('verificationModel.formationDateCantFuture');
  return issues;
}

export function stepOfIssue(key: string): VStep {
  if (key.startsWith('business')) return 'business';
  if (key.startsWith('contact')) return 'contact';
  if (key.startsWith('documents')) return 'documents';
  return 'review';
}

export const issuesFor = (issues: Record<string, string>, step: VStep) => Object.keys(issues).filter((k) => stepOfIssue(k) === step);

/** Formats an EIN as the organizer types: 123456789 → 12-3456789. */
export function formatEin(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 9);
  return d.length > 2 ? `${d.slice(0, 2)}-${d.slice(2)}` : d;
}

export const entityLabel = (id: string) => ENTITY_TYPES.find((e) => e.id === id)?.label ?? id;

export const US_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia', 'Florida',
  'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland',
  'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire',
  'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania',
  'Puerto Rico', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia',
  'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
];
