/**
 * DEC-015: failures caused by database overload or timeouts. The request did no harm (its transaction was
 * rolled back), so the client may retry: the API answers 503 with Retry-After instead of 500.
 */
const TRANSIENT_PG_CODES = new Set([
  '57014', // query_canceled: statement_timeout
  '55P03', // lock_not_available: lock_timeout
  '53300', // too_many_connections
]);

export function isTransientInfrastructureError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && TRANSIENT_PG_CODES.has(code)) return true;
  // node-postgres Pool: no connection became free within connectionTimeoutMillis.
  return err.message.includes('timeout exceeded when trying to connect');
}
