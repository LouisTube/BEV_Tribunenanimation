import { join } from 'node:path';

/** Alle Einstellungen des Betriebs kommen aus Umgebungsvariablen, siehe .env.example. */
export function readConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const dataDir = env.DATA_DIR || 'data';
  const port = Number(env.PORT || 3000);
  const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  if (production && !publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL muss im Betrieb mit https:// beginnen.');
  if (production && !env.SMTP_URL) throw new Error('SMTP_URL fehlt. Ohne Mailversand kann niemand eine Buchung bestätigen.');
  return {
    production,
    publicUrl,
    host: env.HOST || '127.0.0.1',
    port,
    trustProxy: env.TRUST_PROXY || false,
    dbFile: join(dataDir, 'bev.sqlite'),
    smtpUrl: env.SMTP_URL || '',
    mailFrom: env.MAIL_FROM || 'Bühnenersatzverkehr <tickets@localhost>',
    outbox: join(dataDir, 'outbox'),
  };
}
