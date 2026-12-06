import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { handleMultiplayer } from '../multiplayer-server.mjs';
import { BLOCK } from '../src/constants.js';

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
