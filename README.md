# BEV Sitzplatzreservierung in 3D

Besucherinnen und Besucher wählen ihren Platz direkt im Saal: Kamerafahrt, Platzwahl auf der Tribüne,
Blick vom Sitz zur Bühne, Angaben, Ticket. Gebaut mit Three.js und Vite, ohne weiteres Framework.

**Stand:** Testversion für localhost. Es gibt keinen Server, es wird nichts verschickt.

## Starten

```bash
npm install
npm run dev
```

Danach <http://localhost:5173> öffnen. `npm test` prüft Sitzplan, Buchungslogik, Kamerafahrten und Build, `npm run build` erzeugt `dist/`.

## Sitzreihen ändern

Alle Reihen stehen in `src/data/hall.json`. Saal, Saalplan und Belegung bauen sich daraus auf.

```json
{ "label": "K", "type": "cinema", "seats": "1-4, _2, 5-21" }
```

- `seats`: Bereiche und einzelne Plätze. `_2` lässt zwei Sitzbreiten Gang frei
- `type`: `cinema` (blauer Kinosessel auf der Tribüne) oder `chair` (Stuhl auf dem Hallenboden)
- `blocked`: Plätze außerhalb des Verkaufs, `wheelchair`: Rollstuhlplätze (nur auf Anfrage)
- `offset`: rückt eine Reihe um Sitzbreiten ein, wie Reihe A
- Reihenfolge: von der Bühne nach hinten

Die Reihen entsprechen der Sitzplanvorlage aus `ticket.buehnenersatzverkehr.de/app/seating` (Stand 23.12.2026):
Reihe A mit 19, B bis J mit 23, K und L mit 21 Plätzen, zusammen 268. Zwischen Platz 4 und 5 liegt der Aufgang. Gesperrt ist der Block mit den Plätzen 1 bis 4,
Rollstuhlplätze sind A1 bis A6. Vergebene Plätze stehen in `src/data/bookings.json`. Ein Test vergleicht jeden Platz mit
`test/ticketseite-layout.json`. Wird der Plan bewusst geändert, muss diese Datei mitgeändert werden.

> Für einzelne Vorstellungen kann im Ticketsystem ein abweichender Plan hinterlegt sein. Er kommt dort von
> `api.buehnenersatzverkehr.de` und ist hier nicht berücksichtigt.

## Echte Buchungen anbinden

`src/store.js` ist die einzige Stelle mit Buchungslogik.

- Belegte Plätze: `createStore({ booked: new Set(['D-9', …]) })` in `src/main.js` statt `bookedFrom(hall, bookings)`
- Das bestehende System kennt dafür `app/ticket/getSeatsTaken/<Vorstellung>` (belegte Plätze, dort als `D9` geschrieben)
- Reservieren: `reserve({ name, email })` durch den Aufruf des Servers ersetzen. Der Server muss selbst prüfen,
  ob die Plätze noch frei sind. Meldet er einen Konflikt, zeigt das Formular die Fehlermeldung an.

## Sicherheit vor dem Livegang

Der Build trägt eine Inhaltsrichtlinie (CSP) im HTML, siehe `vite.config.js`: nur eigene Dateien, keine eingebetteten Skripte oder
Styles. Spricht die Seite später mit einem Server unter anderer Adresse, muss diese dort in `connect-src` stehen.

Diese Angaben kann nur der Webserver mitschicken:

```
Content-Security-Policy: frame-ancestors 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Strict-Transport-Security: max-age=31536000
```

Wird die Seite in eine andere Domain eingebettet, gehört diese zu `frame-ancestors`.

Alles im Browser lässt sich umgehen. Der Buchungsserver muss deshalb selbst:

- Plätze prüfen: vorhanden, nicht gesperrt, noch frei, höchstens die erlaubte Anzahl, Rollstuhlplätze nur als Anfrage.
  Prüfen und Buchen in einem Schritt, sonst bekommen zwei Leute denselben Platz
- Name und E-Mail prüfen (Länge, Format, keine Zeilenumbrüche) und in E-Mails und Verwaltung als Text ausgeben
- die Reservierungsnummer vergeben und sie allein nicht als Zugang zur Buchung gelten lassen
- Anfragen begrenzen und gegen fremde Seiten absichern (CSRF)
- bei der Belegung nur Platznummern ausgeben, keine Namen

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `src/seating.js` | liest die Saaldatei, berechnet Positionen, liest die Belegung |
| `src/store.js` | Auswahl und Reservierung |
| `src/scene/` | Raum, Bühne mit LED-Wand, Sitze, Licht, Kamera |
| `src/ui/` | Bedienfeld und Saalplan |
| `public/greta-led.webp` | Motiv auf der LED-Wand, austauschbar |
| `docs/konzept.md` | Gestaltungsentscheidungen |
