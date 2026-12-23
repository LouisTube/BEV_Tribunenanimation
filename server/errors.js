/** Fehler, dessen Text der Mensch vor dem Bildschirm lesen soll. */
export class UserError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const notFound = (what = 'Das') => new UserError(404, `${what} gibt es nicht (mehr).`);
