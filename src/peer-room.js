import { RoomService } from './room-service.js';

const CODE_PREFIX = 'DB-1-';
const CONNECT_TIMEOUT = 18000;
const FRAME_SIZE = 10000;

function makePeer() {
  if (typeof RTCPeerConnection === 'undefined') throw new Error('Для прямого подключения откройте игру в Edge, Chrome или Firefox.');
  return new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:global.stun.twilio.com:3478' },
      { urls: 'stun:stun.relay.metered.ca:80' },
      { urls: 'stun:stun.nextcloud.com:3478' },
      { urls: 'stun:stun.sipgate.net:3478' },
    ],
  });
}

function roomError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function encodeDescription(description) {
  return CODE_PREFIX + btoa(JSON.stringify(description));
}

function decodeDescription(code, type) {
  const normalized = code.trim().replace(/\s/g, '');
  try {
    if (!normalized.startsWith(CODE_PREFIX) || normalized.length > 24000) throw new Error();
    const description = JSON.parse(atob(normalized.slice(CODE_PREFIX.length)));
    if (description.type !== type || typeof description.sdp !== 'string') throw new Error();
    return description;
  } catch {
    throw new Error(type === 'offer' ? 'Вставьте приглашение целиком.' : 'Вставьте код ответа целиком.');
  }
}

function waitFor(test, target, events, signal, timeoutMessage, failure) {
  return new Promise((resolve, reject) => {
    const done = (error) => {
      for (const event of events) target.removeEventListener(event, check);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => done(signal.reason?.name === 'TimeoutError' ? new Error(timeoutMessage) : signal.reason);
    const check = () => {
      if (test()) done();
      else if (failure?.()) done(new Error(timeoutMessage));
    };
    if (signal.aborted) { cancel(); return; }
    for (const event of events) target.addEventListener(event, check);
    signal.addEventListener('abort', cancel, { once: true });
    check();
  });
}

async function gather(peer, description, signal) {
  await peer.setLocalDescription(description);
  let hasCandidate = false;
  const onCand = e => { if (e.candidate) hasCandidate = true; };
  peer.addEventListener('icecandidate', onCand);
  try {
    await new Promise((resolve, reject) => {
      const done = (error) => {
        clearTimeout(softTimer);
        peer.removeEventListener('icegatheringstatechange', check);
        signal.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => done(signal.reason?.name === 'TimeoutError'
        ? new Error('Браузер не смог подготовить приглашение.') : signal.reason);
      const check = () => { if (peer.iceGatheringState === 'complete') done(); };
      // Finish promptly after 3.5s if ICE candidates are already gathered (avoid waiting on slow STUNs)
      const softTimer = setTimeout(() => {
        if (hasCandidate || peer.localDescription?.sdp?.includes('a=candidate:')) done();
      }, 3500);
      if (signal.aborted) { cancel(); return; }
      peer.addEventListener('icegatheringstatechange', check);
      signal.addEventListener('abort', cancel, { once: true });
      check();
    });
  } finally {
    peer.removeEventListener('icecandidate', onCand);
  }
  return encodeDescription(peer.localDescription);
}

function waitForChannel(channel, signal) {
  return waitFor(() => channel.readyState === 'open', channel, ['open','close'],
    AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT)]),
    'Связь не установлена. Подключитесь к одной локальной сети и создайте новое приглашение.',
    () => channel.readyState === 'closed');
}

export function servePeer(channel, engine, roomCode, onMemberChange = null) {
  let member;
  channel.addEventListener('message', event => {
    if (typeof event.data !== 'string' || event.data.length > 32768) return;
    let request;
    try { request = JSON.parse(event.data); } catch { return; }
    if (!request || !Number.isSafeInteger(request.id)) return;
    let response;
    let joined = false;
    let left = false;
    try {
      const { action, data } = request;
      if (action === 'join' && !member) {
        member = response = engine.request('join', { code: roomCode, name: data?.name });
        joined = true;
      } else if (member && member.token === data?.token && ['tick','leave','respawn'].includes(action)) {
        response = engine.request(action, { ...data, code: roomCode, token: member.token });
        if (action === 'leave') {
          member = null;
          left = true;
        }
        if (action === 'respawn') member = response;
      } else throw roomError('Сначала войдите в комнату.', 404);
      response = { value: response };
    } catch (error) {
      response = { error: error.message, status: error.status };
    }
    const json = JSON.stringify(response);
    for (let offset = 0; offset < json.length && channel.readyState === 'open'; offset += FRAME_SIZE) {
      try {
        channel.send(JSON.stringify({ id: request.id, data: json.slice(offset, offset + FRAME_SIZE),
          last: offset + FRAME_SIZE >= json.length }));
      } catch {
        break;
      }
    }
    if (joined || left) onMemberChange?.();
  });
  const leave = () => {
    if (!member) return;
    try { engine.request('leave', { code: roomCode, token: member.token }); } catch {}
    member = null;
    onMemberChange?.();
  };
  channel.addEventListener('close', leave);
  return leave;
}

export function remoteRequests(channel) {
  let id = 0;
  const pending = new Map();
  channel.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    const call = pending.get(message?.id);
    if (!call || typeof message.data !== 'string') return;
    call.frames.push(message.data);
    if (!message.last) return;
    try {
      const response = JSON.parse(call.frames.join(''));
      call.complete(response.error ? roomError(response.error, response.status) : null, response.value);
    } catch {
      call.complete(roomError('Получен повреждённый ответ.'));
    }
  });
  channel.addEventListener('close', () => {
    for (const call of pending.values()) call.complete(roomError('Ведущий закрыл комнату.', 404));
  });
  return (action, data, signal = AbortSignal.timeout(10000)) => new Promise((resolve, reject) => {
    if (channel.readyState !== 'open') { reject(roomError('Комната отключена.', 404)); return; }
    const key = ++id;
    const complete = (error, value) => {
      pending.delete(key);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(value);
    };
    const cancel = () => complete(signal.reason);
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener('abort', cancel, { once: true });
    pending.set(key, { frames: [], complete });
    try { channel.send(JSON.stringify({ id: key, action, data })); }
    catch (error) { complete(error); }
  });
}

export class EmbeddedHost {
  constructor(name) {
    this.service = new RoomService(1);
    this.info = this.service.request('create', { name });
    this.peers = new Set();
    this.lobby = true;
    this.transport = {
      request: async (action, body) => this.service.request(action, body),
      close: () => this.close(),
    };
    this.timer = setInterval(() => {
      try {
        const room = this.service.rooms.get(this.info.code);
        const hostPlayer = room
          ? [...room.players.values()].find(p => p.id === this.info.id)
          : null;
        if (this.lobby && hostPlayer) {
          this.service.request('tick', { code: this.info.code, token: hostPlayer.token });
        } else if (hostPlayer) {
          hostPlayer.seen = Date.now();
        }
        this.service.advance();
      } catch {}
    }, 1000);
  }

  cancelInvite() {
    this.invite?.controller.abort();
    this.invite?.peer.close();
    this.invite = null;
  }

  async createInvite() {
    this.cancelInvite();
    const peer = makePeer();
    const channel = peer.createDataChannel('deadblock');
    const controller = new AbortController();
    this.invite = { peer, channel, controller };
    try {
      const offer = await peer.createOffer();
      return await gather(peer, offer, AbortSignal.any([controller.signal, AbortSignal.timeout(CONNECT_TIMEOUT)]));
    } catch (error) {
      this.cancelInvite();
      throw error;
    }
  }

  async accept(code) {
    const invite = this.invite;
    if (!invite) throw new Error('Сначала создайте приглашение.');
    const description = decodeDescription(code, 'answer');
    const { peer, channel, controller } = invite;
    if (peer.signalingState === 'have-local-offer') {
      try { await peer.setRemoteDescription(description); }
      catch { throw new Error('Ответ не подходит к этому приглашению. Создайте новое приглашение.'); }
    }
    const leave = servePeer(channel, this.service, this.info.code);
    try {
      await waitForChannel(channel, controller.signal);
    } catch (error) {
      leave();
      this.cancelInvite();
      throw error;
    }
    this.invite = null;
    this.peers.add(peer);
    const disconnected = () => {
      leave();
      this.peers.delete(peer);
      peer.close();
    };
    channel.addEventListener('close', disconnected, { once: true });
    peer.addEventListener('connectionstatechange', () => {
      if (peer.connectionState === 'failed') disconnected();
    });
  }

  close() {
    clearInterval(this.timer);
    this.onlinePeer?.destroy();
    this.cancelInvite();
    for (const peer of this.peers) peer.close();
    this.peers.clear();
    this.service.rooms.clear();
  }
}

export async function answerInvite(code, signal) {
  const description = decodeDescription(code, 'offer');
  const peer = makePeer();
  let channel;
  const connection = new Promise(resolve => {
    peer.addEventListener('datachannel', event => { channel = event.channel; resolve(channel); }, { once: true });
  });
  signal.addEventListener('abort', () => peer.close(), { once: true });
  try {
    await peer.setRemoteDescription(description);
    const gatherSignal = AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT)]);
    const answer = await gather(peer, await peer.createAnswer(), gatherSignal);
    return {
      answer,
      async join(name) {
        try {
          await waitFor(() => Boolean(channel), peer, ['datachannel','connectionstatechange'],
            AbortSignal.any([signal, AbortSignal.timeout(120000)]), 'Приглашение истекло. Попросите новое приглашение.',
            () => ['failed','closed'].includes(peer.connectionState));
          const incoming = await connection;
          await waitForChannel(incoming, signal);
          const request = remoteRequests(incoming);
          const joinSignal = AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT)]);
          const info = await request('join', { name }, joinSignal);
          return { info, transport: { request, close: () => peer.close() } };
        } catch (error) {
          peer.close();
          throw error;
        }
      },
    };
  } catch (error) {
    peer.close();
    throw error;
  }
}
