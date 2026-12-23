/** Alle Texte und Schalter, die die Verwaltung ändern kann. `text` erlaubt Absätze, **fett** und *kursiv*. */
export const SETTINGS = [
  { group: 'Hinweise', key: 'testmode', label: 'Testmodus anzeigen', type: 'bool', value: '1' },
  { group: 'Hinweise', key: 'maintenance', label: 'Wartungsmodus (keine Buchungen)', type: 'bool', value: '0' },
  { group: 'Hinweise', key: 'info_text', label: 'Allgemeiner Hinweis (leer = aus)', type: 'line', value: '' },
  { group: 'Startseite', key: 'home_header', label: 'Überschrift', type: 'line', value: 'Such dir deinen Platz im Saal' },
  { group: 'Startseite', key: 'home_text', label: 'Text', type: 'text', value: '' },
  { group: 'Buchung', key: 'unconfirmed_minutes', label: 'Unbestätigte Bestellungen verfallen nach (Minuten)', type: 'number', value: '60', min: 10, max: 10080 },
  { group: 'Buchung', key: 'seat_note', label: 'Hinweis zur Platzwahl', type: 'text', value: 'Lass bitte keinen einzelnen Platz frei. Ab Reihe B beginnt die Tribüne mit Stufen, ein barrierefreier Zugang ist dort nicht gewährleistet.' },
  { group: 'Buchung', key: 'order_waiting', label: 'Text: wartet auf Bestätigung', type: 'text', value: 'Wir haben dir eine E-Mail mit einem Bestätigungscode geschickt. Erst mit dem Code ist deine Buchung gültig.' },
  { group: 'Buchung', key: 'order_confirmed', label: 'Text: bestätigt', type: 'text', value: 'Zeig diesen Code an der Abendkasse. Dort bezahlst du deine Karten in bar.' },
  { group: 'Buchung', key: 'order_cancelled', label: 'Text: storniert', type: 'text', value: 'Diese Bestellung ist storniert. Die Plätze sind wieder frei.' },
  { group: 'Plätze auf Anfrage', key: 'request_intro', label: 'Text vor der Anfrage', type: 'text', value: 'Diesen Platz vergeben wir auf Anfrage, damit alles für dich vorbereitet ist. Schreib uns, was du brauchst.' },
  { group: 'Plätze auf Anfrage', key: 'request_done', label: 'Text nach der Anfrage', type: 'text', value: 'Danke, deine Anfrage ist bei uns. Wir melden uns bei dir. Der Platz ist noch nicht fest gebucht.' },
  { group: 'Kontakt und Links', key: 'contact_email', label: 'E-Mail des Veranstalters', type: 'email', value: '' },
  { group: 'Kontakt und Links', key: 'website_url', label: 'Homepage', type: 'url', value: 'https://buehnenersatzverkehr.de' },
  { group: 'Kontakt und Links', key: 'privacy_url', label: 'Datenschutzerklärung', type: 'url', value: '' },
  { group: 'Kontakt und Links', key: 'terms_url', label: 'AGB', type: 'url', value: '' },
  { group: 'Kontakt und Links', key: 'imprint_url', label: 'Impressum', type: 'url', value: '' },
];
const byKey = new Map(SETTINGS.map((s) => [s.key, s]));

export const EMAIL = /^[^\s@<>"(),:;\\[\]]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i;

/** @returns {string|null} Fehlermeldung */
export function checkSetting(key, value) {
  const s = byKey.get(key);
  if (!s || typeof value !== 'string') return 'Unbekannte Einstellung.';
  if (value.length > (s.type === 'text' ? 4000 : 300)) return `${s.label}: Der Text ist zu lang.`;
  if (s.type === 'bool' && !/^[01]$/.test(value)) return `${s.label}: nur an oder aus.`;
  if (s.type === 'number' && !(/^\d{1,6}$/.test(value) && value >= s.min && value <= s.max)) return `${s.label}: ${s.min} bis ${s.max}.`;
  if (s.type === 'email' && value && !EMAIL.test(value)) return `${s.label}: Das ist keine E-Mail-Adresse.`;
  if (s.type === 'url' && value && !/^https?:\/\/[^\s"'<>]+$/.test(value)) return `${s.label}: Die Adresse muss mit https:// beginnen.`;
  return null;
}
