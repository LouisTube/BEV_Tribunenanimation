# BEV Ticketreservierung

Karten reservieren im 3D-Theatersaal, dazu Verwaltung, Vorverkauf und Abendkasse. Funktionsumfang wie
`ticket.buehnenersatzverkehr.de`, eigener Server, keine fremden Dienste.

**Stand:** Testversion für localhost. Es wird keine Mail verschickt und nichts ist öffentlich.

## Installieren und starten

### 1. Was vorher installiert sein muss

| Programm | Wofür | Woher |
| --- | --- | --- |
| **Node.js**, Version 22.13 oder neuer (getestet mit 22.24) | führt Server und Website aus, bringt `npm` gleich mit | <https://nodejs.org>, dort die Fassung „LTS“ |
| **Git** (nicht nötig beim ZIP-Weg, siehe unten) | lädt das Projekt herunter | <https://git-scm.com> |
| Aktueller Browser | zeigt die Seite an | Chrome, Edge, Firefox oder Safari |

Sonst nichts: keine Datenbank, kein Webserver, kein Docker. Unter Linux ist die Node-Fassung der Paketverwaltung oft zu alt, dann von nodejs.org nehmen.

Ein **Terminal** öffnen und prüfen, ob beides da ist. Windows: Startmenü, „Eingabeaufforderung“. Mac: Programme, „Terminal“.
Nach der Installation von Node ein neues Terminal öffnen, das alte kennt Node noch nicht.

```bash
node --version
```

```bash
npm --version
```

Bei Node muss `v22.13` oder höher erscheinen.

### 2. Projekt herunterladen

Im Terminal erst in den Ordner wechseln, in dem das Projekt liegen soll, zum Beispiel `cd Documents`. Dann:

```bash
git clone -b claude/focused-volta-ug5jmb https://github.com/LouisTube/BEV_Tribunenanimation.git
```

`-b …` ist wichtig: Die Plattform liegt auf diesem Branch. Auf `main` steht bisher nur eine leere README. Sobald der Branch übernommen ist, entfällt der Zusatz.

Das Projekt ist auf GitHub nicht öffentlich. Git fragt deshalb beim ersten Mal nach der Anmeldung mit einem GitHub-Konto, das Zugriff hat.

**Ohne Git:** auf GitHub oben links von `main` auf `claude/focused-volta-ug5jmb` umschalten, dann „Code“, „Download ZIP“, und die Datei entpacken.

### 3. In den Projektordner wechseln

**Alle `npm`-Befehle gehören in den Projektordner.** Das ist der Ordner, in dem die Datei `package.json` liegt.

```bash
cd BEV_Tribunenanimation
```

Beim ZIP heißt der Ordner etwas länger. Unter Windows geht es auch so: Ordner im Explorer öffnen, `cmd` in die Adresszeile tippen, Enter.
Zur Kontrolle zeigt `dir` (Windows) oder `ls` (Mac, Linux) die Dateien an, `package.json` muss dabei sein.

### 4. Bausteine installieren

```bash
npm install
```

Das ist nur beim ersten Mal nötig und nach jedem Aktualisieren des Projekts. Es braucht Internet und legt den Ordner `node_modules` an (etwa 135 MB).
Am Ende steht dort `found 0 vulnerabilities` oder eine ähnliche Zusammenfassung. Administratorrechte braucht es nicht.

### 5. Starten

```bash
npm run dev
```

Beim ersten Mal sieht das so aus:

```text
Beispieldaten angelegt. Testzugänge für /intern: verwaltung, vorverkauf, kasse
Passwort (wird nur jetzt angezeigt): XXXXXXXXXXXX

  ➜  Local:   http://localhost:5173/
```

**Das Passwort jetzt notieren**, es gilt für alle drei Zugänge und erscheint nicht noch einmal. Dann im Browser öffnen:

- Ticketseite: <http://localhost:5173>
- Interner Bereich: <http://localhost:5173/intern>

Das Terminal muss offen bleiben, solange die Seite laufen soll. **Beenden** mit `Strg` + `C`. Beim nächsten Mal genügen Schritt 3 und 5, alle Daten bleiben erhalten.

### Bestellung testen

E-Mails werden nicht verschickt, sondern als Textdateien in `data/outbox/` im Projektordner abgelegt. Dort steht nach einer Bestellung der Bestätigungscode.

### Passwort vergessen oder neuer Zugang

In einem zweiten Terminal im Projektordner:

```bash
npm run zugang -- verwaltung admin
```

Der Befehl fragt nach einem neuen Passwort (mindestens 12 Zeichen). Hinter dem Namen steht die Rolle: `admin` (Verwaltung), `presale` (Vorverkauf), `pos` (Abendkasse).
`loeschen` statt der Rolle entfernt den Zugang.

### Wenn etwas nicht klappt

| Meldung | Lösung |
| --- | --- |
| `npm` oder `node` wird nicht gefunden | Node.js installieren, danach ein neues Terminal öffnen |
| `ENOENT … package.json` | Falscher Ordner, siehe Schritt 3. Fehlt die Datei auch im Projektordner, wurde `main` statt des Branches geladen, siehe Schritt 2 |
| `No such built-in module: node:sqlite` oder `Unsupported engine` | Node ist zu alt, neue Fassung installieren |
| „Ausführung von Skripts ist auf diesem System deaktiviert“ (Windows PowerShell) | Die „Eingabeaufforderung“ statt PowerShell verwenden |
| `vite:command-lock` | Die Seite läuft schon in einem anderen Terminal. Dort mit `Strg` + `C` beenden |
| Andere Adresse als 5173 im Terminal | Der Anschluss war belegt. Es gilt die angezeigte Adresse |
| Alles auf Anfang | Seite beenden und den Ordner `data/` entfernen. **Das löscht alle Bestellungen, Events und Zugänge.** Der nächste Start legt neue Beispieldaten an |

### Weitere Befehle

| Befehl | Wirkung |
| --- | --- |
| `npm test` | prüft Buchungslogik, Rechte, Eingaben, Sitzplan, Kamerafahrten und Build |
| `npm run build` | erzeugt die fertige, verkleinerte Fassung in `dist/` |
| `npm start` | startet diese Fassung auf <http://localhost:3000>, vorher `npm run build` ausführen. Nutzt dieselben Daten |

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
