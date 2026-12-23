import { createHmac } from 'node:crypto';
import { UserError } from './errors.js';
import { checkPassword, same, sha256, token } from './secrets.js';

const HOURS = 12;
const WINDOW = 15 * 60_000;
const MAX_FAILS = 20;

/** Anmeldung über ein Cookie, das JavaScript nicht lesen kann. In der Datenbank steht nur der Hash. */
export function createSessions(db, { now, secure }) {
  const name = secure ? '__Host-bev' : 'bev';
  const options = { path: '/', httpOnly: true, sameSite: 'strict', secure };
  const fails = new Map();
  /** Kennzeichen eines Geräts, auf dem die Anmeldung schon einmal gelang. Gilt bis zum nächsten Passwortwechsel. */
  const device = (user) => createHmac('sha256', user.password).update(`Gerät ${user.id}`).digest('base64url');

  return {
    async login(req, reply, username, password) {
      const user = db.get('SELECT * FROM users WHERE username = ?', username);
      const known = user && same(req.cookies[`${name}-g${user.id}`], device(user));
      // Bekannte Geräte zählen für sich, sonst könnten Fremde mit falschen Passwörtern die Kasse aussperren
      const key = `${username.toLowerCase()}${known ? '\n' : ''}`; // Zeilenumbruch kann in keinem Namen stehen
      const time = now();
      for (const [k, f] of fails) if (f.until < time) fails.delete(k);
      const f = fails.get(key) ?? { count: 0, until: time + WINDOW };
      if (f.count >= MAX_FAILS) throw new UserError(429, 'Zu viele Fehlversuche. Bitte warte eine Viertelstunde.');
      // Vor dem Rechnen zählen, sonst kämen gleichzeitige Versuche an der Grenze vorbei
      f.count += 1;
      fails.set(key, f);
      if (!(await checkPassword(password, user?.password))) throw new UserError(401, 'Benutzername oder Passwort stimmt nicht.');
      fails.delete(key);
      const id = token();
      db.run('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', sha256(id), user.id, now() + HOURS * 3_600_000);
      reply.setCookie(name, id, { ...options, maxAge: HOURS * 3600 });
      reply.setCookie(`${name}-g${user.id}`, device(user), { ...options, maxAge: 180 * 86_400 });
      return { username: user.username, role: user.role };
    },
    logout(req, reply) {
      if (req.cookies[name]) db.run('DELETE FROM sessions WHERE id = ?', sha256(req.cookies[name]));
      reply.clearCookie(name, options);
    },
    read(req) {
      const id = req.cookies[name];
      if (!id) return null;
      return db.get('SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?', sha256(id), now()) ?? null;
    },
    clean: () => db.run('DELETE FROM sessions WHERE expires_at <= ?', now()),
  };
}
