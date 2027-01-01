const { PORT, GOOGLE_MAPS_FRONTEND_API_KEY, SITE_URL, RAILWAY_GIT_COMMIT_SHA } = process.env;
const { BOT_PRIVATE_KEY, SIGN_REQUESTS } = process.env;

export const env = {
  PORT: PORT ? Number(PORT) : 8080,
  GOOGLE_MAPS_FRONTEND_API_KEY: GOOGLE_MAPS_FRONTEND_API_KEY ?? "",
  SITE_URL: SITE_URL ?? "",
  COMMIT: RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  /** Signs the requests to the cities' sites (see parsers/botSignature.ts). Secret. Empty if there is none. */
  BOT_PRIVATE_KEY: BOT_PRIVATE_KEY ?? "",
  SIGN_REQUESTS: SIGN_REQUESTS === "true",
};
