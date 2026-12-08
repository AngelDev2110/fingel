export interface Bindings {
  DB: D1Database;
  MEDIA_KV?: KVNamespace;
  ASSETS: Fetcher;
  APP_NAME?: string;
  RP_NAME?: string;
  RP_ID?: string;
  ALLOWED_ORIGINS?: string;
  SESSION_SECRET?: string;
  OWNER_SECRET?: string;
}
