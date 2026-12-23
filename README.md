# BEV Ticketreservierung

Karten reservieren im 3D-Theatersaal, dazu Verwaltung, Vorverkauf und Abendkasse. Funktionsumfang wie
`ticket.buehnenersatzverkehr.de`, eigener Server, keine fremden Dienste.

**Stand:** Testversion für localhost. Es wird keine Mail verschickt und nichts ist öffentlich.

## Starten

Voraussetzung ist Node ab Version 22.13.

```bash
npm install
npm run dev
```

- Ticketseite: <http://localhost:5173>
- Interner Bereich: <http://localhost:5173/intern>

Beim ersten Start entstehen Beispieldaten und die Zugänge `verwaltung`, `vorverkauf` und `kasse`. **Das Passwort steht nur dieses eine Mal
im Terminal.** Neu setzen geht jederzeit:

```bash
npm run zugang -- verwaltung admin
```

Die Rollen heißen `admin`, `presale` und `pos`, mit `loeschen` statt einer Rolle verschwindet der Zugang.

Testmails (Bestätigungscode, Karten, Storno) liegen als Textdateien in `data/outbox/`. Zurück auf Anfang: Server beenden, Ordner `data/` entfernen.

`npm test` prüft Buchungslogik, Rechte, Eingaben, Sitzplan, Kamerafahrten und Build.
`npm run build` und `npm start` starten die fertige Fassung auf <http://localhost:3000>.

## Wer kann was

| | Kunde | Vorverkauf | Abendkasse | Verwaltung |
| --- | --- | --- | --- | --- |
| Freie Plätze buchen | bis 14, mit Bestätigung per E-Mail | bis 14, sofort gültig | bis 14, sofort gültig | unbegrenzt, sofort gültig |
| Rollstuhl- und Hörplätze | Anfrage | nein | ja | ja |
| Gesperrte Plätze | nein | nein | nein | ja |
| Stornieren | selbst bis 12 Stunden vorher | nein | ja, danach mit einem Drittel Gebühr | wie Abendkasse |
| Kassieren | | | ja | nein |
| Plätze umsetzen, Kundendaten ändern | | | nein | ja |
| Events, Termine, Preise, Sitzpläne, Texte | | | | ja |

Der Onlineverkauf endet 15 Minuten vor Beginn. Unbestätigte Bestellungen verfallen nach 60 Minuten (Einstellungen).

## Sitzplan

Pläne malt die Verwaltung je Termin (Events → Termin → Sitzplan). Die Vorlage steht in `src/data/hall.json`, eine Zeichenkette je Reihe mit 27 Feldern:
`.` kein Platz, `1` Stammbestuhlung, `2` Nachbestuhlung, `3` Rollstuhlplatz, `4` gesperrt, `5` Hörgeschädigtenplatz. Gezählt wird je Reihe von Platz 1 an,
Lücken zählen nicht mit. 3D-Saal, Saalplan und Kasse bauen sich daraus auf. Sobald Karten verkauft sind, lassen sich nur noch Kategorien freier Plätze ändern.

Die Vorlage entspricht dem Saalplan vom 23.12.2026: 268 Plätze, Aufgang zwischen 4 und 5, Block 1 bis 4 gesperrt, Rollstuhlplätze A1 bis A6.
Ein Test vergleicht jeden Platz mit `test/ticketseite-layout.json`.

## Sicherheit

- Plätze, Preise, Fristen und Rechte prüft nur der Server. Ein eindeutiger Index in der Datenbank verhindert doppelt verkaufte Plätze
- Passwörter mit scrypt, Sitzungen als HttpOnly-Cookie (in der Datenbank nur der Hash), 12 Stunden gültig, Anmeldeversuche begrenzt. Geräte, auf denen die Anmeldung schon einmal gelang, bleiben dabei zugelassen
- Jede Eingabe hat ein festes Schema, unbekannte Felder werden abgelehnt. Eingegebener Text wird nie als HTML ausgegeben
- Schreibende Anfragen nimmt der Server nur von der eigenen Seite an (CSRF), Inhaltsrichtlinie (CSP) ohne eingebettete Skripte
- Live-Updates enthalten nur Platznummern, keine Namen
- Der Link zu einer Bestellung enthält eine zufällige Kennung hinter dem `#`, sie erscheint nicht in Serverprotokollen

## Vor dem Livegang

Noch nicht ausgerollt. Dafür fehlen:

1. In den Einstellungen: Impressum, Datenschutzerklärung, AGB und Kontakt-E-Mail. Danach Testbetrieb ausschalten
2. Echte Events, Termine und Preise statt der Beispiele. Mit `NODE_ENV=production` legt der Server keine Beispieldaten an
3. `.env` nach `.env.example`: Adresse mit https, Mailserver, `TRUST_PROXY`
4. Webserver mit https davor. Für die Live-Belegung unter `/api/shows/*/live` dort das Puffern abschalten
5. Tägliche Sicherung von `data/bev.sqlite` (`sqlite3 data/bev.sqlite ".backup kopie.sqlite"`) und eine Frist, nach der alte Bestellungen gelöscht werden

## Aufbau

| Ordner | Aufgabe |
| --- | --- |
| `server/booking.js` | Buchungslogik: Plätze, Preise, Fristen, Storno, Kasse |
| `server/routes-*.js`, `schema.js` | Schnittstelle und Eingabeprüfung |
| `shared/` | Sitzplanformat, Status, Einstellungen für Server und Browser |
| `src/main.js`, `src/ui/` | Kundenbereich |
| `src/scene/` | 3D-Saal: Raum, Bühne, Sitze, Licht, Kamera |
| `src/intern/` | Verwaltung und Abendkasse, ohne 3D |
| `docs/konzept.md` | Gestaltungs- und Entwurfsentscheidungen |
