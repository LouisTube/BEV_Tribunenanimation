import { createInterface } from 'node:readline/promises';
import { readConfig } from './config.js';
import { openDb } from './db.js';
import { hashPassword } from './secrets.js';

/** Zugang anlegen oder Passwort ändern: `npm run zugang -- <name> <admin|presale|pos>`, löschen mit `loeschen` als Rolle. */
const [username, role] = process.argv.slice(2);
if (!username || !['admin', 'presale', 'pos', 'loeschen'].includes(role)) {
  console.error('Aufruf: npm run zugang -- <name> <admin|presale|pos|loeschen>');
  process.exit(1);
}
const db = openDb(readConfig().dbFile);
if (role === 'loeschen') {
  db.run('DELETE FROM users WHERE username = ?', username);
  console.log(`Zugang „${username}“ gelöscht.`);
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Passwort nicht als Argument, sonst stünde es in der Prozessliste und im Befehlsverlauf
  const password = process.env.BEV_PASSWORD ?? (await rl.question('Passwort (mindestens 12 Zeichen, wird angezeigt): '));
  rl.close();
  if (password.length < 12) {
    console.error('Das Passwort ist zu kurz.');
    process.exit(1);
  }
  db.run('INSERT INTO users (username, role, password) VALUES (?, ?, ?) ON CONFLICT (username) DO UPDATE SET role = excluded.role, password = excluded.password', username, role, await hashPassword(password));
  // Neues Passwort beendet alle alten Anmeldungen
  db.run('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = ?)', username);
  console.log(`Zugang „${username}“ mit der Rolle ${role} gespeichert.`);
}
db.close();
