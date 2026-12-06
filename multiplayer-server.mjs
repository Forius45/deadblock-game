import { RoomService } from './src/room-service.js';

const rooms = new RoomService();
setInterval(() => rooms.advance(), 100).unref();

export async function handleMultiplayer(req, res, route) {
  if (!route.startsWith('/api/rooms/')) return false;
  const reply = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control':'no-store' }).end(JSON.stringify(data));
  if (req.method !== 'POST') {
    reply(405, { error: 'Используйте меню мультиплеера в игре.' });
    return true;
  }
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32768) { reply(413, { error: 'Слишком большой запрос.' }); return true; }
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const action = route.slice('/api/rooms/'.length);
    reply(200, rooms.request(action, body));
  } catch (error) {
    if (!res.headersSent) reply(error.status || 400, { error: error.status ? error.message : 'Сервер не смог прочитать запрос.' });
  }
  return true;
}
