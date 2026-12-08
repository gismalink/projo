import { createServer } from 'node:http';

const port = Number(process.env.CALENDAR_FIXTURE_PORT ?? 54391);
createServer((req, res) => {
  const match = /^\/api\/calendar\/(\d{4})\/holidays$/.exec(req.url ?? '');
  if (!match) { res.writeHead(404).end(); return; }
  const year = Number(match[1]);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ year, holidays: [{ date: year + '-01-01', name: 'Test holiday' }], shortDays: [], status: 200 }));
}).listen(port, '127.0.0.1');
