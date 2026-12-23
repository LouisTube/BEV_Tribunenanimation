import { el } from './dom.js';

/** Beschriftetes Eingabefeld mit eigener Fehlermeldung. `valid` prüft zusätzlich zur Prüfung des Browsers. */
export function field(id, label, { type = 'text', message = 'Bitte fülle dieses Feld aus.', required = true, value = '', valid = () => true, onInput, rows, hint, ...attrs } = {}) {
  const error = el('p', { class: 'error', id: `${id}-error`, hidden: true }, message);
  const input = rows
    ? el('textarea', { id, rows, required, 'aria-describedby': `${id}-error`, ...attrs })
    : el('input', { id, type, required, 'aria-describedby': `${id}-error`, ...attrs });
  input.value = value;
  const check = () => {
    const ok = input.disabled || (input.checkValidity() && (!required || input.value.trim() !== '') && valid(input.value));
    error.hidden = ok;
    input.setAttribute('aria-invalid', String(!ok));
    return ok;
  };
  input.addEventListener('input', () => {
    onInput?.(input.value);
    if (!error.hidden) check();
  });
  return { node: el('div', { class: 'field' }, el('label', { for: id }, label), hint && el('p', { class: 'field-hint' }, hint), input, error), input, check, get value() { return input.value.trim(); } };
}

export function checkbox(id, label, { checked = false, message = 'Bitte bestätige diesen Punkt.', required = false, onChange } = {}) {
  const error = el('p', { class: 'error', id: `${id}-error`, hidden: true }, message);
  const input = el('input', { id, type: 'checkbox', checked, 'aria-describedby': `${id}-error` });
  const check = () => {
    const ok = !required || input.checked;
    error.hidden = ok;
    input.setAttribute('aria-invalid', String(!ok));
    return ok;
  };
  input.addEventListener('change', () => {
    onChange?.(input.checked);
    if (!error.hidden) check();
  });
  return { node: el('div', { class: 'check' }, input, el('label', { for: id }, label), error), input, check };
}

/** Formular, das nur geprüfte Eingaben weitergibt, während des Sendens sperrt und Fehler darunter meldet. */
export function form(fields, submitLabel, onSubmit, { before = [] } = {}) {
  const failure = el('p', { class: 'error', role: 'alert', hidden: true });
  const submit = el('button', { class: 'btn primary wide', type: 'submit' }, submitLabel);
  const node = el('form', { novalidate: true }, fields.map((f) => f.node), before, failure, submit);
  node.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    failure.hidden = true;
    const bad = fields.filter((f) => f.check && !f.check());
    if (bad.length) {
      bad[0].input.focus();
      return;
    }
    submit.disabled = true;
    try {
      await onSubmit();
    } catch (error) {
      failure.textContent = error.message;
      failure.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  return { node, submit };
}

/** Knopf, der erst nach einer zweiten Bestätigung handelt, statt einen Browserdialog zu öffnen. */
export function confirmButton(label, question, yes, action, { className = 'link' } = {}) {
  const box = el('div', { class: 'confirm' });
  const failure = el('p', { class: 'error', role: 'alert', hidden: true });
  const start = el('button', { class: className, type: 'button', onclick: () => ask() }, label);
  const reset = () => box.replaceChildren(start, failure);
  const ask = () => {
    failure.hidden = true;
    const go = el('button', { class: 'btn danger', type: 'button', async onclick() {
      go.disabled = true;
      try {
        await action();
      } catch (error) {
        failure.textContent = error.message;
        failure.hidden = false;
        reset();
      }
    } }, yes);
    box.replaceChildren(el('p', {}, question), el('div', { class: 'row' }, go, el('button', { class: 'btn outline', type: 'button', onclick: () => { reset(); start.focus(); } }, 'Abbrechen')));
    go.focus();
  };
  reset();
  return box;
}

const PHONE = /^\+?[0-9][0-9 ()/.-]{4,28}$/;
const NAME = /^[\p{L}\p{M}][\p{L}\p{M} ,.'’-]*$/u;
const EMAIL_MESSAGE = 'Gib eine vollständige E-Mail-Adresse an, zum Beispiel name@beispiel.de.';

/** Kontaktfelder für Bestellung und Anfrage. `contact` wird beim Tippen fortgeschrieben. */
export function contactFields(contact, { emailOptional = false } = {}) {
  const bind = (key) => ({ value: contact[key], onInput: (v) => { contact[key] = v; } });
  const name = field('name', 'Vorname', { autocomplete: 'given-name', maxlength: 80, message: 'Gib deinen Vornamen an, ohne Ziffern und Sonderzeichen.', valid: (v) => NAME.test(v.trim()), ...bind('name') });
  const surname = field('surname', 'Nachname', { autocomplete: 'family-name', maxlength: 80, message: 'Gib deinen Nachnamen an, ohne Ziffern und Sonderzeichen.', valid: (v) => NAME.test(v.trim()), ...bind('surname') });
  const email = field('email', 'E-Mail', { type: 'email', autocomplete: 'email', maxlength: 254, message: EMAIL_MESSAGE, ...bind('email') });
  const again = field('email2', 'E-Mail wiederholen', { type: 'email', autocomplete: 'email', maxlength: 254, message: 'Die beiden Adressen stimmen nicht überein.', valid: (v) => v.trim().toLowerCase() === contact.email.trim().toLowerCase(), ...bind('email2') });
  const phone = field('phone', 'Telefon (freiwillig)', { type: 'tel', autocomplete: 'tel', required: false, maxlength: 30, message: 'Diese Telefonnummer ist nicht lesbar.', valid: (v) => !v.trim() || PHONE.test(v.trim()), ...bind('phone') });
  if (!emailOptional) return [name, surname, email, again, phone];
  const sync = (on) => { email.input.disabled = again.input.disabled = on; contact.noEmail = on; };
  const none = checkbox('no-email', 'Kunde hat keine E-Mail', { checked: contact.noEmail, onChange: sync });
  sync(contact.noEmail);
  return [name, surname, none, email, again, phone];
}
export const emptyContact = () => ({ name: '', surname: '', email: '', email2: '', phone: '', noEmail: false });
export const customerOf = (c) => ({ name: c.name.trim(), surname: c.surname.trim(), email: c.noEmail ? '' : c.email.trim(), phone: c.phone.trim() });
