import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export const token = () => randomBytes(24).toString('base64url');
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Gut lesbare Zeichen, ohne I, O, 0 und 1 */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const code = (length) => Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join('');

export function same(a, b) {
  const [x, y] = [a, b].map((v) => createHash('sha256').update(String(v)).digest());
  return timingSafeEqual(x, y);
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 32, COST);
  return `${salt.toString('base64')}$${key.toString('base64')}`;
}

// Unbekannte Namen kosten dieselbe Rechenzeit wie bekannte
const DUMMY = `${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`;
export async function checkPassword(password, stored) {
  const [salt, key] = (stored ?? DUMMY).split('$').map((v) => Buffer.from(v, 'base64'));
  const ok = timingSafeEqual(await derive(password, salt, 32, COST), key);
  return ok && stored !== undefined;
}

/**
 * Rechenaufgabe statt Bilderrätsel: Der Browser sucht die Zahl zu einem Hash.
 * Das bremst Skripte, braucht keinen fremden Dienst und keine Cookies.
 */
export function createCaptcha({ max = 60_000, minutes = 10, now = Date.now } = {}) {
  const secret = randomBytes(32);
  const used = new Map();
  const sign = (text) => createHmac('sha256', secret).update(text).digest('hex');
  return {
    create() {
      const salt = `${(now() + minutes * 60_000).toString(36)}.${randomBytes(12).toString('hex')}`;
      const challenge = sha256(`${salt}:${randomInt(max)}`);
      return { salt, challenge, max, signature: sign(challenge) };
    },
    verify({ salt, number, signature } = {}) {
      const time = now();
      for (const [key, until] of used) if (until < time) used.delete(key);
      if (!/^[0-9a-z]+\.[0-9a-f]{24}$/.test(salt) || !Number.isInteger(number)) return false;
      const until = parseInt(salt.split('.')[0], 36);
      if (!(until > time) || used.has(salt)) return false;
      if (!same(sign(sha256(`${salt}:${number}`)), signature)) return false;
      used.set(salt, until);
      return true;
    },
  };
}
