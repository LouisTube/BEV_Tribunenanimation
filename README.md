# BEV Sitzplatzreservierung in 3D

Besucherinnen und Besucher wählen ihren Platz direkt im Saal: Kamerafahrt, Platzwahl auf der Tribüne,
Blick vom Sitz zur Bühne, Angaben, Ticket. Gebaut mit Three.js und Vite, ohne weiteres Framework.

**Stand:** Testversion für localhost. Es gibt keinen Server, es wird nichts verschickt.

## Starten

```bash
npm install
npm run dev
```

Danach <http://localhost:5173> öffnen. `npm test` prüft Sitzplan, Buchungslogik und Kamerafahrten, `npm run build` erzeugt `dist/`.

## Sitzreihen ändern

Alle Reihen stehen in `src/data/hall.json`. Saal, Saalplan und Belegung bauen sich daraus auf.

```json
{ "label": "11", "type": "cinema", "seats": "17-5" }
```

- `seats`: Bereiche und einzelne Plätze, Lücken durch Komma, zum Beispiel `"23-14, 12-5"`
- `type`: `cinema` (blauer Kinosessel auf der Tribüne) oder `chair` (Stuhl auf dem Hallenboden)
- `offset`: verschiebt eine Reihe um Sitzbreiten, falls gleiche Nummern nicht übereinander stehen
- Reihenfolge: von der Bühne nach hinten

> **Noch vorläufig.** Die Reihen sind vom Foto der Tribüne abgelesen, weil
> `ticket.buehnenersatzverkehr.de/app/seating` beim Bauen nicht erreichbar war. Vor dem Einsatz abgleichen und
> dann `"source": "official"` setzen. Damit verschwindet auch der Hinweis auf der Seite.
> Auf dem Foto nicht sichtbar und deshalb angenommen: die Plätze am rechten Rand der Reihen 1 und 2
> sowie die Zählung der Reihen (Stuhlreihe = Reihe 1).

## Echte Buchungen anbinden

`src/store.js` ist die einzige Stelle mit Buchungslogik.

- Belegte Plätze: `createStore({ booked: new Set(['4-9', …]) })` in `src/main.js` statt `demoBookings(hall)`
- Reservieren: `reserve({ name, email })` durch den Aufruf des Servers ersetzen. Der Server muss selbst prüfen,
  ob die Plätze noch frei sind. Meldet er einen Konflikt, zeigt das Formular die Fehlermeldung an.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `src/seating.js` | liest die Saaldatei, berechnet Positionen, erzeugt die Beispielbelegung |
| `src/store.js` | Auswahl und Reservierung |
| `src/scene/` | Raum, Bühne mit LED-Wand, Sitze, Licht, Kamera |
| `src/ui/` | Bedienfeld und Saalplan |
| `public/greta-led.webp` | Motiv auf der LED-Wand, austauschbar |
| `docs/konzept.md` | Gestaltungsentscheidungen |
