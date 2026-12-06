import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { handleMultiplayer } from '../multiplayer-server.mjs';
import { BLOCK } from '../src/constants.js';
import { RoomService } from '../src/room-service.js';
import { remoteRequests, servePeer } from '../src/peer-room.js';
import { createShortCode, formatShortCode, normalizeShortCode, buildIceServers, channelFor, DEFAULT_STUN_SERVERS } from '../src/internet-room.js';

test('two clients share a room seed, block edits and server clock', async () => {
  const server = http.createServer((req, res) => handleMultiplayer(req, res, req.url));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const request = async (action, body) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/rooms/' + action,
        { method: 'POST', body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    };
    const { data: host } = await request('create', { name: 'Алиса' });
    const { data: guest } = await request('join', { name: 'Борис', code: host.code });
    assert.equal(guest.seed, host.seed);
    assert.notEqual(guest.token, host.token);
    const state = { x: 8.5, y: 7, z: 8.5, yaw: 0 };
    const first = await request('tick', {
      code: host.code, token: host.token, state, sequence: 1,
      blocks: [[8,7,6,BLOCK.CHEST], [100,7,100,BLOCK.CHEST]],
    });
    assert.deepEqual(first.data.blocks, [[8,7,6,BLOCK.CHEST]]);
    const second = await request('tick', { code: guest.code, token: guest.token, state, sequence: 1 });
    assert.deepEqual(second.data.blocks, first.data.blocks);
    assert.deepEqual(second.data.players.map(player => player.name), ['Алиса','Борис']);
    assert.equal(second.data.clock.weather, first.data.clock.weather);
    assert.ok(Math.abs(second.data.clock.time - first.data.clock.time) < .01);
    const { data: respawned } = await request('respawn', { code: guest.code, token: guest.token });
    assert.equal(respawned.id, guest.id);
    assert.notEqual(respawned.token, guest.token);
    assert.equal(respawned.blocks['8,7,6'], BLOCK.CHEST);
    const expired = await request('tick', { code: guest.code, token: guest.token });
    assert.equal(expired.status, 404);
    await request('leave', respawned);
    const after = await request('tick', { code: host.code, token: host.token, revision: second.data.revision });
    assert.equal(after.data.players.length, 1);
    assert.deepEqual(after.data.blocks, []);
    await request('leave', host);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('short internet room codes generate, format, and normalize cleanly', () => {
  const code = createShortCode();
  assert.equal(code.length, 8);
  const formatted = formatShortCode(code);
  assert.match(formatted, /^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
  assert.equal(normalizeShortCode(`  ${formatted.toLowerCase()}  `), code);
  assert.equal(normalizeShortCode('123'), null);
  assert.equal(normalizeShortCode('OOOO-0000'), null);
});

test('servePeer and remoteRequests synchronize join, block edits, and leave over framed peer channel', async () => {
  const service = new RoomService(1);
  const hostInfo = service.request('create', { name: 'Ведущий' });

  const hostChannel = new EventTarget();
  const guestChannel = new EventTarget();
  hostChannel.readyState = 'open';
  guestChannel.readyState = 'open';
  hostChannel.send = data => queueMicrotask(() => guestChannel.dispatchEvent(new MessageEvent('message', { data })));
  guestChannel.send = data => queueMicrotask(() => hostChannel.dispatchEvent(new MessageEvent('message', { data })));

  servePeer(hostChannel, service, hostInfo.code);
  const request = remoteRequests(guestChannel);
  const joined = await request('join', { name: 'Друг' });
  assert.equal(joined.seed, hostInfo.seed);

  const tick = await request('tick', {
    token: joined.token,
    revision: joined.revision,
    sequence: 1,
    state: { x: 8.5, y: 7, z: 8.5, yaw: 0 },
    blocks: [[8, 7, 6, BLOCK.CHEST]],
  });
  assert.deepEqual(tick.blocks, [[8, 7, 6, BLOCK.CHEST]]);
  assert.equal(tick.players.length, 2);

  await request('leave', { token: joined.token });
  assert.equal(service.rooms.get(hostInfo.code).players.size, 1);
});

test('internet multiplayer builds verified STUN/TURN servers, handles PeerJS NotOpenYet race, and separates spawn offsets', async () => {
  const servers = buildIceServers({
    urls: 'turn:relay.example.com:3478?transport=udp, turns:relay.example.com:5349?transport=tcp',
    username: 'u1',
    credential: 'p1',
  });
  assert.equal(servers.length, DEFAULT_STUN_SERVERS.length + 2);
  assert.ok(servers.some(s => s.urls === 'stun:global.stun.twilio.com:3478'));
  const turns = servers.filter(s => typeof s.urls === 'string' && s.urls.startsWith('turn'));
  assert.deepEqual(turns.map(t => t.urls), ['turn:relay.example.com:3478?transport=udp', 'turns:relay.example.com:5349?transport=tcp']);
  assert.equal(turns[0].username, 'u1');
  assert.equal(turns[0].credential, 'p1');

  // Simulate PeerJS DataConnection race: open=false initially, then open event fires later
  const listeners = new Map();
  const sent = [];
  const fakeConn = {
    open: false,
    dataChannel: { readyState: 'connecting', send: (d) => sent.push('dc:' + d) },
    on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
    emit(ev, ...args) { for (const fn of listeners.get(ev) || []) fn(...args); },
    send(d) {
      if (!this.open) {
        this.emit('error', { type: 'not-open-yet', message: 'Connection is not open' });
        return;
      }
      sent.push('conn:' + d);
    },
    close() {},
  };
  const ch = channelFor(fakeConn);
  ch.send('hello-before-open');
  assert.equal(sent.length, 0);
  // Transient not-open-yet error must NOT close the channel!
  let closed = false;
  ch.addEventListener('close', () => { closed = true; });
  fakeConn.emit('error', { type: 'not-open-yet' });
  assert.equal(closed, false);
  // Once open fires, queued payload flushes automatically
  fakeConn.open = true;
  fakeConn.emit('open');
  assert.deepEqual(sent, ['conn:hello-before-open']);

  // RoomService gives host and guests distinct spawn coordinates so avatars are immediately visible!
  const svc = new RoomService(2);
  const host = svc.request('create', { name: 'Хост' });
  const guest = svc.request('join', { code: host.code, name: 'Гость' });
  assert.ok(host.spawn && guest.spawn);
  assert.ok(Math.hypot(host.spawn.x - guest.spawn.x, host.spawn.z - guest.spawn.z) >= 1.5);
});
