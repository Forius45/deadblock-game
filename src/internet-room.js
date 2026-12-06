import { Peer } from 'peerjs/dist/bundler.mjs';
import { CITY_GENERATOR_VERSION } from './city.js';
import { remoteRequests, servePeer } from './peer-room.js';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEADLINE = 22000;

export function createShortCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), value => ALPHABET[value % ALPHABET.length]).join('');
}

export function normalizeShortCode(input) {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase().replace(/[\s-]/g, '');
  return code.length === 8 && [...code].every(char => ALPHABET.includes(char)) ? code : null;
}

export function formatShortCode(code) {
  const clean = normalizeShortCode(code);
  return clean ? `${clean.slice(0, 4)}-${clean.slice(4)}` : '';
}

function peerId(code) {
  return 'deadblock-' + CITY_GENERATOR_VERSION + '-' + code;
}

function options(turn) {
  const iceServers = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  if (turn?.urls && /^turns?:[^\s]+$/i.test(turn.urls)) {
    const entry = { urls: turn.urls };
    if (turn.username) entry.username = turn.username;
    if (turn.credential) entry.credential = turn.credential;
    iceServers.push(entry);
  }
  return { secure: true, config: { iceServers } };
}

function readableError(error) {
  if (error?.type === 'peer-unavailable') return new Error('Комната не найдена. Проверьте код и убедитесь, что ведущий в игре.');
  if (error?.type === 'unavailable-id') return new Error('Код занят — попробуйте создать комнату ещё раз.');
  if (error?.type === 'browser-incompatible') return new Error('Этот браузер не поддерживает прямое подключение.');
  if (error?.type === 'network' || error?.type === 'server-error' || error?.type === 'socket-error') {
    return new Error('Служба приглашений недоступна. Попробуйте ещё раз или откройте режим «Локальная сеть».');
  }
  return error;
}

function awaitOpen(connection, peer, signal) {
  if (connection.open || connection.dataChannel?.readyState === 'open') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const connected = () => finish();
    const closed = () => finish(new Error('Подключение закрылось.'));
    const failed = error => finish(readableError(error));
    const aborted = () => finish(signal.reason?.name === 'TimeoutError'
      ? new Error('Не удалось подключиться напрямую. На этой сети может понадобиться TURN.') : signal.reason);
    function finish(error) {
      connection.off('open', connected);
      connection.off('error', failed);
      if (connection !== peer) {
        connection.off('close', closed);
        peer.off('error', failed);
      }
      signal.removeEventListener('abort', aborted);
      if (error) reject(error);
      else resolve();
    }
    if (signal.aborted) { aborted(); return; }
    connection.on('open', connected);
    connection.on('error', failed);
    if (connection !== peer) {
      connection.on('close', closed);
      peer.on('error', failed);
    }
    signal.addEventListener('abort', aborted, { once: true });
  });
}

function channelFor(connection) {
  const channel = new EventTarget();
  let closedOnce = false;
  const emitClose = () => {
    if (closedOnce) return;
    closedOnce = true;
    channel.dispatchEvent(new Event('close'));
  };
  Object.defineProperty(channel, 'readyState', {
    get: () => (connection.open || connection.dataChannel?.readyState === 'open') ? 'open' : 'closed',
  });
  channel.send = value => connection.send(value);
  connection.on('data', data => {
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    channel.dispatchEvent(new MessageEvent('message', { data: payload }));
  });
  connection.on('close', emitClose);
  connection.on('error', () => { emitClose(); connection.close(); });
  connection.on('iceStateChanged', state => {
    if (state === 'failed' || state === 'closed') emitClose();
  });
  return channel;
}

export async function openInternetRoom(host, turn, cancel, onPeerChange = null) {
  const code = createShortCode();
  const formatted = formatShortCode(code);
  const peer = new Peer(peerId(code), options(turn));
  host.onlinePeer = peer;
  const deadline = AbortSignal.any([cancel, AbortSignal.timeout(DEADLINE)]);
  try {
    await awaitOpen(peer, peer, deadline);

    // Keep signaling socket alive during long sessions so new friends can always join with the 8-char code
    let reconnectAttempts = 0;
    peer.on('disconnected', () => {
      if (peer.destroyed || reconnectAttempts >= 5) return;
      reconnectAttempts++;
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) {
          try { peer.reconnect(); } catch {}
        }
      }, 1500 * reconnectAttempts);
    });
    peer.on('open', () => { reconnectAttempts = 0; });

    peer.on('connection', connection => {
      if (connection.label !== 'deadblock') {
        connection.close();
        return;
      }
      const ch = channelFor(connection);
      const notify = () => {
        const room = host.service.rooms.get(host.info.code);
        onPeerChange?.(room ? room.players.size : 1);
      };
      servePeer(ch, host.service, host.info.code);
      ch.addEventListener('message', () => setTimeout(notify, 30));
      ch.addEventListener('close', () => setTimeout(notify, 30));
    });
    host.info.displayCode = formatted;
    return formatted;
  } catch (error) {
    peer.destroy();
    throw error;
  }
}

export async function joinInternetRoom(code, name, turn, cancel) {
  const normalized = normalizeShortCode(code);
  if (!normalized) throw new Error('Введите код из восьми букв и цифр (например, ABCD-EFGH).');
  const formatted = formatShortCode(normalized);
  const peer = new Peer(options(turn));
  const deadline = AbortSignal.any([cancel, AbortSignal.timeout(DEADLINE)]);
  try {
    await awaitOpen(peer, peer, deadline);
    const connection = peer.connect(peerId(normalized), { label: 'deadblock', reliable: true, serialization: 'raw' });
    if (!connection) throw new Error('Браузер не смог открыть канал связи.');
    const channel = channelFor(connection);
    await awaitOpen(connection, peer, deadline);
    const request = remoteRequests(channel);
    const info = await request('join', { name }, deadline);
    info.displayCode = formatted;
    return { info, transport: { request, close: () => peer.destroy() } };
  } catch (error) {
    peer.destroy();
    throw error;
  }
}
