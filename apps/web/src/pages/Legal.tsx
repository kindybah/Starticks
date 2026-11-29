import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Input, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';

const UPDATED = 'November 29, 2026';
const CONTACT = 'privacy@starticks.com';

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="container legal">
      <p className="eyebrow">Legal</p>
      <h1>{title}</h1>
      <p className="muted text-sm">Last updated {UPDATED}</p>
      <div className="legal__body">{children}</div>
    </article>
  );
}

/**
 * Template privacy policy covering what Starticks actually stores. Have it reviewed by a lawyer for your
 * jurisdiction (e.g. GDPR/CCPA specifics) before launch.
 */
export function Privacy() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        Starticks (“we”) runs an event discovery and ticketing platform on starticks.com, organizer.starticks.com and our iOS and
        Android apps. This policy explains what we collect, why, and the choices you have.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name, email address and a securely hashed password (we never store your password itself).</li>
        <li><strong>Orders and tickets:</strong> the events you book, ticket types, prices, the attendee name and email you enter, and check-in status.</li>
        <li><strong>Organizer content:</strong> events, images, ticket designs and organizer profile details you publish.</li>
        <li><strong>Likes:</strong> events you save.</li>
        <li><strong>Technical data:</strong> standard server logs (such as IP address, device and request details) used for security and troubleshooting, kept for up to 30 days.</li>
      </ul>
      <p>We don’t sell your personal information, and we don’t use third-party advertising trackers.</p>
      <h2>How we use it</h2>
      <ul>
        <li>To run your account, issue and validate tickets, and show your orders.</li>
        <li>To let organizers manage their events: organizers see the attendee name, email, ticket type and check-in status for their own events.</li>
        <li>To keep the service secure, prevent fraud and comply with the law.</li>
      </ul>
      <h2>Camera</h2>
      <p>The mobile app asks for camera access only so organizers can scan ticket QR codes at the door. Images are processed on the device and never uploaded.</p>
      <h2>Where data is stored</h2>
      <p>Data is stored on Amazon Web Services in the EU (Ireland, eu-west-1), encrypted in transit and at rest.</p>
      <h2>How long we keep it</h2>
      <p>
        We keep your account until you delete it. When you delete your account we remove your profile, likes and saved designs.
        Ticket orders are kept as the organizer’s sales records (and for tax and accounting obligations), but are no longer linked to an active account.
      </p>
      <h2>Your rights and choices</h2>
      <ul>
        <li>You can view and update your details in your account.</li>
        <li>
          You can delete your account at any time in the app (Account → Delete account) or on the web at{' '}
          <Link to="/account/delete">starticks.com/account/delete</Link>.
        </li>
        <li>You can ask us for a copy of your data, or to correct or erase it, by emailing <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</li>
      </ul>
      <h2>Children</h2>
      <p>Starticks isn’t directed to children under 13, and we don’t knowingly collect their data.</p>
      <h2>Changes</h2>
      <p>We’ll post any changes here and update the date above. For significant changes we’ll notify you by email or in the app.</p>
      <h2>Contact</h2>
      <p>Questions: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </LegalPage>
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms of service">
      <p>By using Starticks you agree to these terms. If you don’t agree, please don’t use the service.</p>
      <h2>Accounts</h2>
      <p>Keep your login details secure and give accurate information. You’re responsible for activity on your account. We may suspend accounts that break these terms or the law.</p>
      <h2>Tickets</h2>
      <ul>
        <li>Tickets are sold by event organizers. The organizer is responsible for the event, including changes, cancellations and refunds according to the refund policy shown on the event page.</li>
        <li>Each ticket has a unique QR code and may be scanned once. Don’t copy or resell tickets where the organizer or the law prohibits it.</li>
        <li>Service fees shown at checkout are non-refundable unless an event is cancelled or the law requires otherwise.</li>
      </ul>
      <h2>Organizers</h2>
      <p>
        Organizers must have the right to run and sell tickets for their events, describe them accurately, honour valid tickets and their published refund
        policy, and comply with applicable laws. Organizers may only use attendee data to run their events.
      </p>
      <h2>Acceptable use</h2>
      <p>Don’t misuse the service: no unlawful, misleading or harmful content, no attempts to break security, and no automated scraping.</p>
      <h2>Liability</h2>
      <p>
        Starticks provides the platform “as is”. To the extent the law allows, we aren’t liable for events run by organizers or for indirect losses. Nothing in these terms
        limits rights you have under consumer law.
      </p>
      <h2>Changes and contact</h2>
      <p>
        We may update these terms and will post changes here. Contact <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    </LegalPage>
  );
}

/** Account deletion page; Google Play requires a web URL for it, and the app links here too. */
export function DeleteAccount() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(password);
      logout();
      toast('Your account has been deleted');
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LegalPage title="Delete your account">
      <p>Deleting your Starticks account is permanent. Here’s what happens:</p>
      <ul>
        <li>Your profile, saved events and ticket designs are removed, and you’re signed out everywhere.</li>
        <li>Tickets you’ve bought stop appearing in an account. Download or print any upcoming tickets first.</li>
        <li>Order records stay with event organizers as their sales records (see our <Link to="/privacy">privacy policy</Link>).</li>
        <li>Organizers with upcoming events that have ticket sales need to cancel those events (or wait until they end) first.</li>
      </ul>
      {user ? (
        <form className="legal__form stack" onSubmit={submit} noValidate>
          <p>
            Signed in as <strong>{user.email}</strong>.
          </p>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Confirm with your password">
            {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
          </Field>
          <Button type="submit" variant="danger" loading={busy} disabled={!password}>
            Permanently delete my account
          </Button>
        </form>
      ) : (
        <Alert tone="info">
          <span>
            <Link to="/login?next=/account/delete">Log in</Link> to delete your account, or email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> from the address on your account.
          </span>
        </Alert>
      )}
    </LegalPage>
  );
}
