/** Anfrage an den Server. Fehler tragen die Meldung für die Anzeige und weitere Angaben des Servers. */
export async function api(method, path, body, { order } = {}) {
  const raw = body instanceof Blob;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { ...(body !== undefined && { 'content-type': raw ? body.type : 'application/json' }), ...(order && { 'x-order': order }) },
      body: raw || body === undefined ? body : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Keine Verbindung zum Server. Prüfe dein Internet und versuche es noch einmal.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Da ist etwas schiefgegangen. Bitte versuche es noch einmal.'), { status: res.status, data });
  return data;
}

/**
 * Belegung eines Termins mitlesen. Nach Funklöchern verbindet sich der Browser selbst neu, nach einer Fehlerantwort
 * (Neustart hinter dem Webserver, zu viele Anfragen) gibt er dagegen auf: dann hier noch einmal versuchen.
 */
export function watchShow(showId, onTaken) {
  let source;
  let timer;
  const connect = () => {
    source = new EventSource(`/api/shows/${showId}/live`);
    source.onmessage = (e) => onTaken(JSON.parse(e.data));
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) timer = setTimeout(connect, 15_000);
    };
  };
  connect();
  return () => {
    clearTimeout(timer);
    source.close();
  };
}

/**
 * Rechenaufgabe gegen automatische Bestellungen. Läuft im Hintergrund, während das Formular ausgefüllt wird.
 * Aufteilung in Pakete, damit die Seite dabei bedienbar bleibt.
 */
async function solve() {
  const { salt, challenge, max, signature } = await api('GET', '/captcha');
  const encoder = new TextEncoder();
  const wanted = challenge.match(/../g).map((h) => parseInt(h, 16));
  for (let from = 0; from < max; from += 500) {
    const hashes = await Promise.all(Array.from({ length: Math.min(500, max - from) }, (_, i) => crypto.subtle.digest('SHA-256', encoder.encode(`${salt}:${from + i}`))));
    const hit = hashes.findIndex((h) => {
      const bytes = new Uint8Array(h);
      return wanted.every((b, i) => bytes[i] === b);
    });
    if (hit >= 0) return { salt, number: from + hit, signature };
  }
  throw new Error('Die Sicherheitsprüfung ist fehlgeschlagen. Lade die Seite bitte neu.');
}

let ready = null;
/** Vorab rechnen; Lösungen sind einmalig und zehn Minuten gültig. */
export function prepareCaptcha() {
  if (ready && Date.now() - ready.at < 8 * 60_000) return;
  ready = { at: Date.now(), result: solve() };
  ready.result.catch(() => { ready = null; });
}
export async function takeCaptcha() {
  prepareCaptcha();
  const { result } = ready;
  ready = null;
  return result;
}
