import { buildApp } from './app.js';
import { readConfig } from './config.js';
import { openDb } from './db.js';
import { code, hashPassword } from './secrets.js';
import { seed } from './seed.js';

/** Datenbank und Server vorbereiten, für den Betrieb wie für `npm run dev`. */
export async function openServer(env = process.env) {
  const config = readConfig(env);
  const db = openDb(config.dbFile);
  const app = await buildApp({ db, config, logger: true });
  app.addHook('onClose', async () => db.close());
  if (!config.production && seed(db, app.booking)) {
    const password = code(12);
    const hash = await hashPassword(password);
    for (const [name, role] of [['verwaltung', 'admin'], ['vorverkauf', 'presale'], ['kasse', 'pos']]) {
      db.run('INSERT OR IGNORE INTO users (username, role, password) VALUES (?, ?, ?)', name, role, hash);
    }
    console.log(`\nBeispieldaten angelegt. Testzugänge für /intern: verwaltung, vorverkauf, kasse\nPasswort (wird nur jetzt angezeigt): ${password}\n`);
  }
  return { app, config, db };
}
