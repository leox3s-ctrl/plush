/**
 * Several teams on one server: each team is a separate Plush process with its own data folder,
 * and the gateway (server/gateway.ts) forwards every request to the right one.
 *
 * TEAMWERK_TENANT is the team's ID. Empty = the main team (as before, one team per server).
 * Secrets that come back from outside (webhook token, OAuth state) carry it at the front as "id.",
 * so the gateway can route them to the team without sign-in. base64url contains no dot.
 */
export const TENANT = (process.env.TEAMWERK_TENANT ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/** Puts the team ID in front of a secret that comes back from outside. */
export const scoped = (secret: string) => (TENANT ? `${TENANT}.${secret}` : secret);

/**
 * Additional teams only run with their own API key or their own endpoint: a Claude subscription must not run through
 * someone else's service, and this server's login belongs to the operator.
 */
export const apiKeyOnly = !!TENANT || process.env.TEAMWERK_API_KEY_ONLY === '1';
