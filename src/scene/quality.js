/**
 * Wie fein der Saal gezeichnet wird. Kamerafahrten sollen auf jedem Gerät mit mindestens 25 Bildern je Sekunde laufen:
 * Vor der ersten Fahrt wird gemessen, währenddessen nachgeregelt. Im Stillstand darf ein Bild länger dauern und ist schärfer.
 * Reicht auch die einfachste Darstellung nicht, wird umgeblendet statt gefahren.
 */
const LIMIT = 36; // ms im Mittel. 25 Bilder je Sekunde wären 40, 30 (Stromsparmodus mancher Handys) sind 33,3
const MOVING = 19; // Ziel je Bild einer Fahrt, mit Luft für Aussetzer und die übrige Seite
const RESTING = 70; // Ziel im Stillstand, Farbwechsel beim Zeigen auf Sitze bleiben damit flüssig
const RESTING_CUT = 350; // ohne Fahrten zählt das scharfe Bild mehr
/** Kleinste Auflösung in Bildpunkten je CSS-Pixel. Einfach heißt: ohne Leuchten, Schatten, Kantenglättung und Nebenlichter. */
const LEAST = { full: 0.6, simple: 0.4 };
const SPARE = 26; // erst darunter wird die Auflösung wieder erhöht, ein Schritt kostet höchstens ein Viertel mehr Zeit
const WINDOW = 5;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export class Quality {
  constructor(max) {
    this.max = max;
    this.tier = 'full';
    this.cuts = false;
    this.moving = max;
    this.resting = max;
    this.ceiling = max; // darüber hat es zuletzt geruckelt
    this.recent = [];
    this.skip = 0;
    this.good = 0;
  }

  /** `measure(tier, ratio)` zeichnet die teuerste Stelle der Fahrten und liefert die Dauer in ms. */
  calibrate(measure) {
    for (const tier of ['full', 'simple']) {
      this.tier = tier;
      const low = Math.min(LEAST[tier], this.max);
      const a = measure(tier, low);
      // Vor dem Verzicht auf Fahrten zählt die Pflicht, nicht das Ziel: Ruhende Grafikkarten messen sich langsamer
      if (a <= (tier === 'simple' ? LIMIT * 0.8 : MOVING)) {
        const high = Math.min(this.max, low * 2);
        const slope = Math.max(0.01, high > low ? (measure(tier, high) - a) / (high ** 2 - low ** 2) : 0);
        const fit = (budget) => clamp(Math.sqrt(Math.max(0, low ** 2 + (budget - a) / slope)), low, this.max);
        this.moving = fit(MOVING);
        this.resting = fit(RESTING);
        this.ceiling = this.max;
        return;
      }
      if (tier === 'simple') {
        this.#cut();
        this.resting = clamp(low * Math.sqrt(RESTING_CUT / a), low, this.max);
      }
    }
  }

  #cut() {
    this.cuts = true;
    this.moving = Math.min(LEAST.simple, this.max);
  }

  /** Neue Zählung: Pause, verdeckter Saal oder andere Bildgröße. */
  restart() {
    this.recent.length = 0;
    this.skip = 1;
  }

  /**
   * Abstand zum vorigen Bild einer laufenden Bewegung. `steady`: Rundflug, in dem sich die Auflösung wieder herantasten darf.
   * @param {{ steady?: boolean, simpleReady?: boolean }} options simpleReady: einfache Beleuchtung lässt sich ohne Aussetzer einschalten
   * @returns {boolean} ob sich etwas geändert hat
   */
  frame(ms, { steady = false, simpleReady = true } = {}) {
    if (this.cuts) return false;
    if (this.skip > 0) {
      this.skip -= 1;
      return false;
    }
    this.recent.push(Math.min(ms, 90)); // ein einzelner Aussetzer der Seite ist noch kein langsames Gerät
    if (this.recent.length > WINDOW) this.recent.shift();
    if (this.recent.length < 3) return false;
    const mean = this.recent.reduce((s, v) => s + v, 0) / this.recent.length;
    const middle = [...this.recent].sort((x, y) => x - y)[this.recent.length >> 1];
    if (mean <= LIMIT || middle < 30) { // ein oder zwei Aussetzer zwischen schnellen Bildern liegen nicht an der Auflösung
      this.good = mean <= SPARE ? this.good + 1 : 0;
      if (!steady || this.good < 90 || this.moving >= this.ceiling) return false;
      this.good = 0;
      this.moving = Math.min(this.ceiling, this.moving * 1.12);
      this.resting = Math.max(this.resting, this.moving);
      this.skip = 1;
      return true;
    }
    this.good = 0;
    const least = Math.min(LEAST[this.tier], this.max);
    if (this.moving > least) {
      this.ceiling = Math.max(least, this.moving * 0.95);
      const latest = this.recent.slice(-2).reduce((s, v) => s + v, 0) / 2; // bei einem Einbruch gleich weit genug herunter
      const factor = clamp(Math.sqrt(MOVING / latest), 0.45, 0.85);
      this.moving = Math.max(least, this.moving * factor);
      this.resting = Math.max(this.moving, this.resting * factor);
      this.restart();
      return true;
    }
    if (this.tier === 'simple') this.#cut();
    else if (simpleReady) {
      this.tier = 'simple';
      this.ceiling = this.max;
    } else return false;
    this.restart();
    return true;
  }
}
