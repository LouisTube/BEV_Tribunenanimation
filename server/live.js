/**
 * Verteilt Änderungen an offene Seiten (Server-Sent Events).
 * Gesendet werden nur belegte Plätze, nie Namen. Die Kasse lädt Einzelheiten danach selbst nach.
 */
export function createLive({ taken, max = 2000, perClient = 30 }) {
  const rooms = new Map();
  const clients = new Map();
  const waiting = new Map();
  let total = 0;

  const send = (showId) => {
    waiting.delete(showId);
    const room = rooms.get(showId);
    if (!room) return;
    const message = `data: ${JSON.stringify(taken(showId))}\n\n`;
    for (const res of room) res.write(message);
  };
  const beat = setInterval(() => {
    for (const room of rooms.values()) for (const res of room) res.write(':\n\n');
  }, 25_000);
  beat.unref();

  return {
    /** Mehrere Änderungen kurz hintereinander ergeben eine Nachricht. */
    changed(showId) {
      if (rooms.has(showId) && !waiting.has(showId)) waiting.set(showId, setTimeout(send, 80, showId));
    },
    /** @returns {boolean} false, wenn schon zu viele Verbindungen offen sind */
    join(showId, ip, res) {
      const mine = clients.get(ip) ?? 0;
      if (total >= max || mine >= perClient) return false;
      total += 1;
      clients.set(ip, mine + 1);
      if (!rooms.has(showId)) rooms.set(showId, new Set());
      const room = rooms.get(showId);
      room.add(res);
      res.write(`retry: 4000\ndata: ${JSON.stringify(taken(showId))}\n\n`);
      res.on('close', () => {
        room.delete(res);
        if (!room.size) rooms.delete(showId);
        total -= 1;
        const left = clients.get(ip) - 1;
        if (left) clients.set(ip, left);
        else clients.delete(ip);
      });
      return true;
    },
    close() {
      clearInterval(beat);
      for (const t of waiting.values()) clearTimeout(t);
      for (const room of rooms.values()) for (const res of room) res.end();
    },
  };
}
