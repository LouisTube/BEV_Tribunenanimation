import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import rateLimit, { normalizeIP } from '@fastify/rate-limit';
import serveStatic from '@fastify/static';
import Fastify from 'fastify';
import { createBooking } from './booking.js';
import { UserError } from './errors.js';
import { createLive } from './live.js';
import { createMailer } from './mail.js';
import { customerRoutes } from './routes-customer.js';
import { staffRoutes } from './routes-staff.js';
import { createCaptcha, sha256 } from './secrets.js';
import { createSessions } from './sessions.js';

/** Nur eigene Dateien, keine eingebetteten Skripte oder Styles, kein Einbetten in fremde Seiten */
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' blob:", "font-src 'self'", "connect-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'",
].join('; ');

const DIST = fileURLToPath(new URL('../dist', import.meta.url));

/** Adressen der bisherigen Ticketseite führen weiter ans richtige Ziel. */
const REDIRECTS = { '/app/home': '/', '/app': '/', '/admin': '/intern', '/admin/login': '/intern', '/pos': '/intern', '/pos/login': '/intern', '/presale': '/intern', '/presale/login': '/intern' };

export async function buildApp({ db, config, now = Date.now, mailer, captcha = createCaptcha({ now }), logger = false, dist = DIST }) {
  const app = Fastify({
    logger: logger && { level: 'warn' }, // einzelne Anfragen (Stufe „info“) bleiben unprotokolliert
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
    requestTimeout: 120_000, // Fastify schaltet die Grenze von Node sonst ab, halbe Anfragen blieben ewig offen
    // Unbekannte Felder ablehnen und nichts stillschweigend umwandeln
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  });

  let live;
  const booking = createBooking(db, { now, onChange: (showId) => live.changed(showId) });
  live = createLive({ taken: booking.taken });
  const send = mailer ?? createMailer({ smtpUrl: config.smtpUrl, from: config.mailFrom, outbox: config.outbox, log: app.log });
  const sessions = createSessions(db, { now, secure: config.publicUrl.startsWith('https://') });

  await app.register(cookie);
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    // Angemeldete zählen je Zugang, damit sich Kasse und Gäste im selben WLAN nicht gegenseitig bremsen
    keyGenerator: (req) => (req.user ? `Zugang ${req.user.id}` : normalizeIP(req.ip)),
    errorResponseBuilder: () => new UserError(429, 'Das waren zu viele Anfragen. Bitte warte kurz und versuche es noch einmal.'),
  });

  const allowed = new Set([new URL(config.publicUrl).origin]);
  const fromHere = (origin) => allowed.has(origin) || (!config.production && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin ?? ''));

  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
    });
    if (config.publicUrl.startsWith('https://')) reply.header('strict-transport-security', 'max-age=31536000');
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
    // Schutz vor fremden Seiten, die im Namen angemeldeter Personen senden
    if (!['GET', 'HEAD'].includes(req.method) && !fromHere(req.headers.origin)) throw new UserError(403, 'Diese Anfrage kam nicht von der Ticketseite.');
  });

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/')) req.user = sessions.read(req);
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof UserError) return reply.code(error.status).send({ error: error.message, ...error.extra });
    if (error.validation) return reply.code(400).send({ error: 'Die Eingaben sind unvollständig oder nicht gültig.', field: error.validation[0]?.instancePath || undefined });
    if (error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.statusCode === 413 ? 'Die Datei ist zu groß.' : 'Die Anfrage ist nicht gültig.' });
    }
    req.log.error(error);
    return reply.code(500).send({ error: 'Da ist etwas schiefgegangen. Bitte versuche es noch einmal.' });
  });

  const context = { db, config, booking, live, send, captcha, sessions, now, sha256 };
  await app.register(customerRoutes, { prefix: '/api', ...context });
  await app.register(staffRoutes, { prefix: '/api/staff', ...context });

  for (const [from, to] of Object.entries(REDIRECTS)) app.get(from, (req, reply) => reply.redirect(to, 302));
  if (existsSync(dist)) {
    await app.register(serveStatic, {
      root: dist,
      preCompressed: true,
      cacheControl: false,
      setHeaders: (reply, path) => reply.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'),
    });
    app.get('/bestellung', (req, reply) => reply.sendFile('index.html'));
    app.get('/intern', (req, reply) => reply.sendFile('intern.html'));
  }
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'Diese Seite gibt es nicht.' }));

  const timer = setInterval(() => {
    try {
      booking.expire();
      sessions.clean();
    } catch (error) {
      app.log.error(error); // Datenbank gerade gesperrt oder Platte voll: beim nächsten Mal wieder, statt den Server zu beenden
    }
  }, 30_000);
  timer.unref();
  // Offene Live-Verbindungen vor dem Schließen beenden, sonst wartet der Server auf sie
  app.addHook('preClose', async () => {
    clearInterval(timer);
    live.close();
  });
  app.decorate('booking', booking);
  return app;
}
