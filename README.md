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
{ "label": "K", "type": "cinema", "seats": "1-4, _2, 5-21" }
```

- `seats`: Bereiche und einzelne Plätze. `_2` lässt zwei Sitzbreiten Gang frei
- `type`: `cinema` (blauer Kinosessel auf der Tribüne) oder `chair` (Stuhl auf dem Hallenboden)
- `offset`: rückt eine Reihe um Sitzbreiten ein, wie Reihe A
- Reihenfolge: von der Bühne nach hinten

Die Reihen entsprechen der Sitzplanvorlage aus `ticket.buehnenersatzverkehr.de/app/seating` (Stand 23.12.2026):
Reihe A mit 19, B bis J mit 23, K und L mit 21 Plätzen, zusammen 268. Ein Test vergleicht jeden Platz mit
`test/ticketseite-layout.json`. Wird der Plan bewusst geändert, muss diese Datei mitgeändert werden.

> Für einzelne Vorstellungen kann im Ticketsystem ein abweichender Plan hinterlegt sein. Er kommt dort von
> `api.buehnenersatzverkehr.de` und ist hier nicht berücksichtigt.

## Echte Buchungen anbinden

`src/store.js` ist die einzige Stelle mit Buchungslogik.

- Belegte Plätze: `createStore({ booked: new Set(['D-9', …]) })` in `src/main.js` statt `demoBookings(hall)`
- Das bestehende System kennt dafür `app/ticket/getSeatsTaken/<Vorstellung>` (belegte Plätze, dort als `D9` geschrieben)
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
