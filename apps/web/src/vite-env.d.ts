/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Absolute URL of the other app, for cross-links (e.g. "Create events" → organizer). */
  readonly VITE_CUSTOMER_URL?: string;
  readonly VITE_ORGANIZER_URL?: string;
  readonly VITE_ADMIN_URL?: string;
}
