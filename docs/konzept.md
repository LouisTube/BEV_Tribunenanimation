# Konzept: 3D-Sitzplatzreservierung

**Zweck.** Besucherinnen und Besucher von „Greta – Faust ohne Faust“ suchen ihren Platz dort aus, wo er
wirklich ist: im Saal. Die neue Oberfläche ersetzt später `ticket.buehnenersatzverkehr.de/app/seating`.

**Ablauf.** Ankommen (Kamerafahrt durch den Saal) → Termin → Plätze → Angaben → Prüfen → Ticket.
Der Ablauf wird als Linienverlauf der „Theaterlinie 49“ gezeigt, weil er tatsächlich eine Folge von Halten ist.

**Raum.** Abstrahiert nach den Fotos: ansteigende Tribüne mit blauen Kinosesseln, Stuhlreihe davor,
Satteldach mit Stahlbindern, rote Wand, Kleinflugzeug, Technikinsel; gegenüber die Bühne mit LED-Wand,
Podesten, Treppen, Ästen und Drehscheibe.

**Platzzustände.**

| Zustand | Darstellung im Raum | zusätzliches Merkmal |
| --- | --- | --- |
| frei | Blau, leuchtet | Sitzfläche hochgeklappt, helle Nummer |
| gebucht | fast schwarz | keine Nummer lesbar |
| ausgewählt | Hellgrün, leuchtet stark | Sitzfläche klappt herunter |

**Farben (CI).** `#efefef`, `#424242`, `#d6eb9a`, `#85b762`, `#4b9434`, `#9b3f9c`, `#5d3471`.
Blau kommt nur aus den Sesseln, Weinrot nur von der LED-Wand.

**Schrift.** Fira Sans: aus derselben Werkstatt wie die Hausschrift der Berliner Verkehrsbetriebe
und der humanistischen Schrift im CI-Blatt nahe. Wird lokal ausgeliefert.

**Ansätze.** (a) React + react-three-fiber: mehr Abhängigkeiten ohne Gewinn bei einer Ansicht.
(b) Three.js mit Vite und reinem JavaScript: klein, leicht in ein bestehendes System einzubetten. **Gewählt.**
(c) Modell aus Blender: schöner im Detail, aber Reihen wären nicht mehr datengetrieben.

**Plattform.** Ein kleiner Server (Node, Fastify) mit SQLite-Datei statt mehrerer Dienste: Ein Theater mit einigen hundert
Plätzen je Termin braucht nicht mehr, und Sicherung heißt eine Datei kopieren. Plätze, Preise, Fristen und Rechte entscheidet nur der Server.
Verwaltung und Abendkasse laufen ohne 3D, damit sie auch auf alten Rechnern schnell sind.

**Bewusst anders als die bisherige Ticketseite.**

| Bisher | Hier | Grund |
| --- | --- | --- |
| Beschreibungen als HTML | Text mit Absätzen, Listen, **fett**, *kursiv* | kein fremder Code auf der Seite |
| unbestätigte Bestellungen | verfallen nach 60 Minuten (einstellbar) | sonst blockieren sie Plätze |
| Bild-Captcha | Rechenaufgabe im Hintergrund | barrierefrei, kein Drittanbieter |
| drei Anmeldeseiten | eine unter `/intern`, die alten Adressen leiten weiter | gleiche Zugänge, weniger Wege |
| „Neue Bestellung“ an der Kasse unfertig | vollständig, mit Kassieren in einem Schritt | wird am Abend gebraucht |

**Flüssige Kamerafahrten.** Ziel sind mindestens 25 Bilder je Sekunde auf jedem Gerät (`src/scene/quality.js`). Hinter dem Ladebild misst die Seite,
was das Gerät schafft. Danach richten sich Auflösung und Beleuchtung während der Fahrt, im Stillstand wird das Bild schärfer. Bricht das Tempo ein, regelt sie
nach drei bis fünf Bildern nach. Reicht auch die einfachste Darstellung nicht, etwa ohne Grafikkarte, blendet sie um, statt zu ruckeln.
Schatten und neue Sitzpläne werden nicht während einer Fahrt berechnet. Mit `?fix` in der Adresse bleibt alles auf höchster Qualität, nur für Prüfungen.

**Grenzen dieser Version.** Keine Onlinezahlung (bezahlt wird an der Abendkasse, wie bisher). Zugänge legt man auf dem Server an.
Termine, Preise und Texte sind Beispiele. Noch nicht auf einem Server ausgerollt.
