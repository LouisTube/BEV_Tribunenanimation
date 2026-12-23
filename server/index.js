// Termine gelten in deutscher Zeit, egal wo der Server steht. Muss vor dem ersten Datum gesetzt sein.
process.env.TZ = 'Europe/Berlin';

const { openServer } = await import('./open.js');
const { app, config, db } = await openServer();
if (!db.get('SELECT 1 FROM users LIMIT 1')) console.log('Noch keine Zugänge vorhanden. Anlegen mit: npm run zugang -- <name> admin');

await app.listen({ host: config.host, port: config.port });
console.log(`Server läuft auf http://${config.host}:${config.port}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => process.exit(0)));
