/**
 * Mehrere Teams auf einem Server: Jedes Team ist ein eigener Teamwerk-Prozess mit eigenem Datenordner,
 * das Gateway (server/gateway.ts) leitet jede Anfrage an den richtigen weiter.
 *
 * TEAMWERK_TENANT ist die Kennung des Teams. Leer = das Haupt-Team (wie bisher, ein Team pro Server).
 * Geheimnisse, die von außen zurückkommen (Webhook-Token, OAuth-state), tragen sie vorn mit „kennung.“,
 * damit das Gateway sie ohne Anmeldung dem Team zuordnen kann. base64url enthält keinen Punkt.
 */
export const TENANT = (process.env.TEAMWERK_TENANT ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/** Hängt die Team-Kennung vor ein Geheimnis, das von außen zurückkommt. */
export const scoped = (secret: string) => (TENANT ? `${TENANT}.${secret}` : secret);

/**
 * Weitere Teams laufen nur mit eigenem API-Key oder eigenem Endpunkt: Ein Claude-Abo darf nicht über
 * einen fremden Dienst laufen, und die Anmeldung dieses Servers gehört dem Betreiber.
 */
export const apiKeyOnly = !!TENANT || process.env.TEAMWERK_API_KEY_ONLY === '1';
