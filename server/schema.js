/** Bausteine für die Prüfung aller Eingaben (JSON Schema). */
export const object = (properties, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
export const line = (maxLength, minLength = 0) => ({ type: 'string', minLength, maxLength, pattern: '^[^\\u0000-\\u001f\\u007f]*$' });
export const text = (maxLength, minLength = 0) => ({ type: 'string', minLength, maxLength, pattern: '^[^\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]*$' });
export const id = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
export const idText = { type: 'string', pattern: '^[1-9][0-9]{0,14}$' };
export const orderId = { type: 'string', pattern: '^[A-Za-z0-9_-]{32}$' };
export const seat = { type: 'string', pattern: '^[A-L]-[1-9][0-9]?$' };
export const bool = { type: 'boolean' };
export const time = { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' };
export const date = { type: 'string', pattern: '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' };
export const optional = (schema) => ({ ...schema, type: [schema.type, 'null'] });

const EMAIL = '^[^\\s@<>"(),:;\\\\\\[\\]]{1,64}@[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$';
export const email = { type: 'string', maxLength: 254, pattern: EMAIL };
export const emailOrEmpty = { type: 'string', maxLength: 254, pattern: `^$|${EMAIL}` };
export const phone = { type: 'string', maxLength: 30, pattern: '^$|^\\+?[0-9][0-9 ()/.-]{4,28}$' };
export const personName = { type: 'string', minLength: 1, maxLength: 80, pattern: "^[\\p{L}\\p{M}][\\p{L}\\p{M} ,.'’-]*$" };
export const captcha = object({
  salt: { type: 'string', maxLength: 60 },
  number: { type: 'integer', minimum: 0, maximum: 10_000_000 },
  signature: { type: 'string', maxLength: 64 },
});
