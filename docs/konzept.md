# Konzept: 3D-Sitzplatzreservierung

**Zweck.** Besucherinnen und Besucher von „Greta – Faust ohne Faust“ suchen ihren Platz dort aus, wo er
wirklich ist: im Saal. Die neue Oberfläche ersetzt später `ticket.buehnenersatzverkehr.de/app/seating`.

**Ablauf.** Ankommen (Kamerafahrt durch den Saal) → Plätze wählen → Angaben → Ticket.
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

**Grenzen dieser Version.** Kein Server, keine Zahlung. Belegung ist erzeugt, Reservierungen liegen im Browser.
