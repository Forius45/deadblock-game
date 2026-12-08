import { Peer } from 'peerjs/dist/bundler.mjs';
import { CITY_GENERATOR_VERSION } from './city.js';
import { remoteRequests, servePeer } from './peer-room.js';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEADLINE = 24000;
const TEXT_DECODER = new TextDecoder();

export const DEFAULT_STUN_SERVERS = [
  'stun:global.stun.twilio.com:3478',
  'stun:stun.relay.metered.ca:80',
  'stun:stun.nextcloud.com:3478',
  'stun:stun.sipgate.net:3478',
  'stun:stun.miwifi.com:3478',
  'stun:stun.l.google.com:19302',
];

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
  return 'deadblock-room-' + code;
}

export function buildIceServers(turn) {
  const iceServers = DEFAULT_STUN_SERVERS.map(urls => ({ urls }));
  if (turn?.urls) {
    const list = String(turn.urls)
      .split(/[\n,;]+/)
      .map(s => s.trim())
      .filter(s => /^turns?:[^\s]+$/i.test(s));
    for (const urls of list) {
      const entry = { urls };
      if (turn.username) entry.username = turn.username;
      if (turn.credential) entry.credential = turn.credential;
      iceServers.push(entry);
    }
  }
  return iceServers;
}

function peerOptions(turn) {
  return {
    secure: true,
    pingInterval: 5000,
    config: {
      iceServers: buildIceServers(turn),
    },
  };
}

function readableError(error) {
  if (error?.type === 'peer-unavailable') {
    return new Error('Комната не найдена. Проверьте код и убедитесь, что ведущий не закрыл игру.');
  }
  if (error?.type === 'unavailable-id') {
    return new Error('Код занят — попробуйте создать комнату ещё раз.');
  }
  if (error?.type === 'browser-incompatible') {
    return new Error('Этот браузер не поддерживает WebRTC. Откройте игру в Chrome, Edge или Firefox.');
  }
  if (error?.type === 'network' || error?.type === 'server-error' || error?.type === 'socket-error' || error?.type === 'disconnected') {
    return new Error('Нет связи с сервером приглашений. Проверьте интернет или используйте «Локальная сеть» / Radmin VPN.');
  }
  return error instanceof Error ? error : new Error(String(error || 'Ошибка подключения.'));
}

function isConnectionReady(target, peer) {
  if (target === peer) return Boolean(peer.open && !peer.disconnected);
  return Boolean(target.open || target.dataChannel?.readyState === 'open');
}

function awaitOpen(target, peer, signal) {
  if (isConnectionReady(target, peer)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const connected = () => finish();
    const closed = () => finish(new Error('Соединение закрылось до завершения входа.'));
    const failed = error => {
      if (error?.type === 'not-open-yet') return;
      finish(readableError(error));
    };
    const iceChanged = state => {
      if (state === 'failed') {
        finish(new Error('Не удалось пробить NAT напрямую. Попробуйте TURN-ретранслятор или общую сеть (LAN / Radmin VPN).'));
      }
    };
    const aborted = () => finish(
      signal.reason?.name === 'TimeoutError'
        ? new Error('Время ожидания вышло: прямой канал не открылся. Попробуйте ещё раз, включите TURN или Radmin VPN.')
        : signal.reason,
    );
    const poll = target !== peer
      ? setInterval(() => {
        if (target.open || target.dataChannel?.readyState === 'open') finish();
      }, 60)
      : null;

    function finish(error) {
      if (poll) clearInterval(poll);
      target.off('open', connected);
      target.off('error', failed);
      if (target !== peer) {
        target.off('close', closed);
        target.off('iceStateChanged', iceChanged);
        peer.off('error', failed);
      }
      signal.removeEventListener('abort', aborted);
      if (error) reject(error);
      else resolve();
    }

    if (signal.aborted) { aborted(); return; }
    target.on('open', connected);
    target.on('error', failed);
    if (target !== peer) {
      target.on('close', closed);
      target.on('iceStateChanged', iceChanged);
      peer.on('error', failed);
    }
    signal.addEventListener('abort', aborted, { once: true });
  });
}

function decodePayload(data) {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return TEXT_DECODER.decode(data);
  if (ArrayBuffer.isView(data)) return TEXT_DECODER.decode(data);
  try { return JSON.stringify(data); } catch { return ''; }
}

export function channelFor(connection) {
  const channel = new EventTarget();
  const outgoing = [];
  let closedOnce = false;

  const isOpen = () => !closedOnce && Boolean(connection.open || connection.dataChannel?.readyState === 'open');

  const emitClose = () => {
    if (closedOnce) return;
    closedOnce = true;
    outgoing.length = 0;
    channel.dispatchEvent(new Event('close'));
  };

  const deliver = value => {
    if (closedOnce) return false;
    try {
      if (connection.open) {
        connection.send(value);
        return true;
      }
      if (connection.dataChannel?.readyState === 'open') {
        connection.dataChannel.send(value);
        return true;
      }
    } catch (error) {
      if (error?.type !== 'not-open-yet') {
        emitClose();
        try { connection.close(); } catch {}
      }
    }
    return false;
  };

  const flush = () => {
    while (outgoing.length && !closedOnce) {
      if (!deliver(outgoing[0])) break;
      outgoing.shift();
    }
  };

  Object.defineProperty(channel, 'readyState', {
    get: () => (isOpen() ? 'open' : 'closed'),
  });

  channel.send = value => {
    if (closedOnce) return;
    outgoing.push(value);
    flush();
  };

  const boundChannels = new WeakSet();
  const bindDataChannel = () => {
    const dc = connection.dataChannel;
    if (!dc || boundChannels.has(dc)) return;
    boundChannels.add(dc);
    dc.addEventListener?.('open', flush);
    dc.addEventListener?.('close', emitClose);
  };
  bindDataChannel();

  connection.on('open', () => {
    bindDataChannel();
    flush();
  });
  connection.on('data', data => {
    const payload = decodePayload(data);
    if (payload) channel.dispatchEvent(new MessageEvent('message', { data: payload }));
  });
  connection.on('close', emitClose);
  connection.on('error', error => {
    // PeerJS emits 'not-open-yet' if send() races the open event; never kill the connection for it.
    if (error?.type === 'not-open-yet') return;
    emitClose();
    try { connection.close(); } catch {}
  });
  connection.on('iceStateChanged', state => {
    if (state === 'failed' || state === 'closed') emitClose();
  });
  return channel;
}

export async function openInternetRoom(host, turn, cancel, onPeerChange = null) {
  const code = createShortCode();
  const formatted = formatShortCode(code);
  const peer = new Peer(peerId(code), peerOptions(turn));
  host.onlinePeer = peer;
  const deadline = AbortSignal.any([cancel, AbortSignal.timeout(DEADLINE)]);
  try {
    await awaitOpen(peer, peer, deadline);

    // Keep signaling socket alive during long sessions so new friends can always join with the 8-char code
    let reconnectAttempts = 0;
    let reconnectTimer = null;
    const scheduleReconnect = () => {
      if (reconnectTimer || peer.destroyed || reconnectAttempts >= 8) return;
      reconnectAttempts++;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!peer.destroyed && peer.disconnected) {
          try { peer.reconnect(); } catch {}
        }
      }, Math.min(10000, 1200 * reconnectAttempts));
    };

    peer.on('disconnected', scheduleReconnect);
    peer.on('error', error => {
      if (peer.destroyed) return;
      if (['network', 'socket-error', 'server-error', 'disconnected'].includes(error?.type)) {
        scheduleReconnect();
      }
    });
    peer.on('open', () => {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
      reconnectAttempts = 0;
    });
    peer.on('close', () => {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    });

    let lastCount = 1;
    const notify = () => {
      if (peer.destroyed) return;
      const room = host.service.rooms.get(host.info.code);
      const count = room ? room.players.size : 1;
      if (count !== lastCount) {
        lastCount = count;
        onPeerChange?.(count);
      }
    };

    peer.on('connection', connection => {
      if (connection.label !== 'deadblock') {
        connection.close();
        return;
      }
      const ch = channelFor(connection);
      servePeer(ch, host.service, host.info.code, notify);
      ch.addEventListener('close', notify);
    });
    host.info.displayCode = formatted;
    return formatted;
  } catch (error) {
    peer.destroy();
    throw error;
  }
}

export async function joinInternetRoom(code, name, turn, cancel, onStatus = null) {
  const normalized = normalizeShortCode(code);
  if (!normalized) throw new Error('Введите код из восьми букв и цифр (например, ABCD-EFGH).');
  const formatted = formatShortCode(normalized);
  const peer = new Peer(peerOptions(turn));
  const deadline = AbortSignal.any([cancel, AbortSignal.timeout(DEADLINE)]);
  try {
    onStatus?.('Подключаемся к серверу приглашений…');
    await awaitOpen(peer, peer, deadline);

    onStatus?.('Ищем комнату ' + formatted + ' и открываем P2P-канал…');
    const connection = peer.connect(peerId(normalized), {
      label: 'deadblock',
      reliable: true,
      serialization: 'raw',
    });
    if (!connection) throw new Error('Браузер не смог открыть канал связи.');
    const channel = channelFor(connection);
    await awaitOpen(connection, peer, deadline);

    onStatus?.('Синхронизируем мир с ведущим…');
    const request = remoteRequests(channel);
    const info = await request('join', { name }, deadline);
    if (Number.isInteger(info.version) && info.version > CITY_GENERATOR_VERSION) {
      throw new Error('У ведущего более новая версия игры — обновите Мёртвый Блок.');
    }
    info.displayCode = formatted;
    return { info, transport: { request, close: () => peer.destroy() } };
  } catch (error) {
    peer.destroy();
    throw error;
  }
}
