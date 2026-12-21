import { defineEnvVars } from "@sveltejs/kit/env";

// Optional in dev (falls back to console OTP logging when RESEND_API_KEY is unset).
export const variables = defineEnvVars({
  RESEND_API_KEY: { schema: (input) => input },
  RESEND_FROM: { schema: (input) => input },
  GITHUB_CLIENT_ID: { static: true },
  GITHUB_CLIENT_SECRET: { static: true },
  GOOGLE_OAUTH_CLIENT_ID: { static: true },
  GOOGLE_OAUTH_CLIENT_SECRET: { static: true },
  GOOGLE_OAUTH_REDIRECT_URI: { static: true },
});
