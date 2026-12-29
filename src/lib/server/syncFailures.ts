import { DrizzleQueryError } from "drizzle-orm";

/** Loggable text for an error: only message and code, since a query's params and Postgres `detail` hold row values. */
export function describeError(e: unknown): string {
  const cause = e instanceof DrizzleQueryError ? e.cause : e;
  if (!(cause instanceof Error)) return String(cause);
  const { code } = cause as Error & { code?: string };
  return code ? `${cause.message} (${code})` : cause.message;
}

/** What should fail a sync run, as loggable lines. */
export function syncFailures(
  statements: PromiseSettledResult<{ errors: string[] }>,
  alerts: PromiseSettledResult<{ failedToLoad: number }>,
): string[] {
  const failures =
    statements.status === "fulfilled"
      ? [...statements.value.errors]
      : [describeError(statements.reason)];
  if (alerts.status === "rejected") failures.push(describeError(alerts.reason));
  else if (alerts.value.failedToLoad)
    failures.push(`${alerts.value.failedToLoad} alert email(s) failed to load`);
  return failures;
}
