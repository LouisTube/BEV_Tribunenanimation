import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import { CATEGORY_NAME, seatName } from '../shared/plan.js';
import { dateName, groupTickets, money } from '../shared/order.js';

/** Ohne SMTP_URL landen Mails als Textdatei im Ordner `outbox`, es geht also nichts nach außen. */
export function createMailer({ smtpUrl, from, outbox, log = console }) {
  const transport = smtpUrl ? nodemailer.createTransport(smtpUrl) : null;
  let count = 0;
  return async function send({ to, subject, text }) {
    if (!to) return;
    try {
      if (transport) await transport.sendMail({ from, to, subject, text, disableFileAccess: true, disableUrlAccess: true });
      else if (outbox) {
        mkdirSync(outbox, { recursive: true, mode: 0o700 });
        const file = join(outbox, `${Date.now()}-${(count += 1)}.txt`);
        writeFileSync(file, `An: ${to}\nBetreff: ${subject}\n\n${text}\n`, { mode: 0o600 });
        log.info?.(`Testmail abgelegt: ${file}`);
      }
    } catch (error) {
      // Die Buchung gilt trotzdem; der Kunde kann die Mail erneut anfordern.
      log.error?.(`Mail konnte nicht verschickt werden: ${error.message}`);
    }
  };
}

const showLines = (o) => `${o.event_name}, ${o.show_name}\n${dateName(o.date)}, Beginn ${o.start} Uhr, Einlass ${o.entry} Uhr`;
const ticketLines = (tickets) => {
  const open = tickets.filter((t) => !t.cancelled);
  const lines = groupTickets(open).map((g) => `${g.seats.length} x ${CATEGORY_NAME[g.category]}, ${g.typeName}: ${money(g.sum)}\n  ${g.seats.map(seatName).join('\n  ')}`);
  return `${lines.join('\n')}\nGesamt: ${money(open.reduce((sum, t) => sum + t.price, 0))}`;
};
// Hinter dem # steht nichts in Serverprotokollen oder Referrern.
export const orderLink = (base, o, withCode = false) => `${base}/bestellung#${o.id}${withCode ? `.${o.verification}` : ''}`;
/** Hinter Punkten im Namen eine Lücke: Mailprogramme machen sonst aus „www.beispiel.de“ als Vorname einen Link an fremde Adressen. */
const greeting = (o) => `Hallo ${o.name.replace(/\.(?=\p{L}{2})/gu, '. ')},`;
const signature = 'Bühnenersatzverkehr Theaterlinie 49 e.V.';

export const mails = {
  confirm: (o, base) => ({
    to: o.email,
    subject: `Bitte bestätige deine Bestellung ${o.code}`,
    text: `${greeting(o)}

bitte bestätige deine Bestellung mit diesem Code: ${o.verification}

Oder öffne diesen Link und tippe auf „Bestätigen“:
${orderLink(base, o, true)}

Ohne Bestätigung verfällt sie am ${new Date(o.expires_at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} Uhr.

${showLines(o)}
${ticketLines(o.tickets)}

Du hast nichts bestellt? Dann ignoriere diese Mail, die Plätze werden von selbst wieder frei.

${signature}`,
  }),
  confirmed: (o, base) => ({
    to: o.email,
    subject: `Deine Karten für ${o.event_name}, Bestellung ${o.code}`,
    text: `${greeting(o)}

deine Bestellung ${o.code} ist bestätigt.

${showLines(o)}
${ticketLines(o.tickets)}

Du bezahlst in bar an der Abendkasse. Hole die Karten bitte bis 20 Minuten vor Beginn ab, sonst gehen sie zurück in den Verkauf.

Ansehen oder stornieren:
${orderLink(base, o)}

${signature}`,
  }),
  cancelled: (o) => ({
    to: o.email,
    subject: `Bestellung ${o.code} storniert`,
    text: `${greeting(o)}

deine Bestellung ${o.code} ist storniert.

${showLines(o)}

${signature}`,
  }),
  // Ohne die Nachricht: Die Adresse ist ungeprüft, sonst ließe sich beliebiger Text an Fremde schicken
  requested: (r) => ({
    to: r.email,
    subject: `Deine Anfrage ${r.code}`,
    text: `${greeting(r)}

wir haben deine Anfrage erhalten und melden uns bei dir. Der Platz ist noch nicht fest gebucht.

${showLines(r)}${r.seat ? `\n${seatName(r.seat)}` : ''}

${signature}`,
  }),
  requestForTeam: (r, to, base) => ({
    to,
    subject: `Neue Platzanfrage ${r.code}`,
    text: `Es gibt eine neue Anfrage für einen Platz.

${showLines(r)}${r.seat ? `\n${seatName(r.seat)}` : ''}

Bearbeiten: ${base}/intern#/anfragen`,
  }),
};
