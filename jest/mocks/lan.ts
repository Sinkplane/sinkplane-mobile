/**
 * A fake local network of Sinkplane TVs behind the `react-native-zeroconf` and
 * `react-native-tcp-socket` mocks. `mockLan.addTv(...)` advertises a TV (running scans find it);
 * the phone's requests reach it over the fake sockets and it answers like the TV app does, with the
 * shared protocol. Tests change a TV (`mockLan.update(...)`: sign it in, make it unreachable or
 * silent) and inspect what it was asked (`tv.requests`, `tv.plays`, `tv.queued`).
 */
import type { Service, ZeroconfError } from 'react-native-zeroconf';

import {
  decodeCompanionRequest,
  encodeCompanionMessage,
  type CompanionErrorCode,
  type CompanionFeature,
  type CompanionResponse,
} from '@/shared';

export interface FakeTv {
  readonly id: string;
  name: string;
  host: string;
  port: number;
  signedIn: boolean;
  /** The code it shows while signed out (`null`: between two codes). */
  userCode: string | null;
  expiresInSeconds: number;
  /** The advertised TXT `v` (protocol version). */
  txtVersion: string;
  /** `false`: connections are refused (Sinkplane is closed, or the TV is off). */
  reachable: boolean;
  /** `false`: connections are accepted, but nothing ever answers. */
  answers: boolean;
  /** Sent instead of the protocol answer (e.g. garbage). */
  rawReply: string | null;
  /** `true`: answers are computed on arrival but only delivered by `mockLan.release(id)`. */
  holdReplies: boolean;
  /** Deliveries waiting for `mockLan.release(id)`. */
  readonly held: (() => void)[];
  /** Request lines it received, in order. */
  readonly requests: string[];
  /** Post ids it opened. */
  readonly plays: string[];
  /** What its status lists (`[]`: a TV from before the play queue, which answers `queue` as a bad request). */
  features: CompanionFeature[];
  /** Answered to a signed-in `queue` instead of adding the post (e.g. `unavailable`). */
  queueError: CompanionErrorCode | null;
  /** Post ids it added to its play queue, in order. */
  readonly queued: string[];
}

export type FakeTvOptions = Partial<Omit<FakeTv, 'requests' | 'plays' | 'queued' | 'held'>>;

/** The last scan the app started (`useZeroconf` options). */
export interface ScanOptions {
  readonly type: string | undefined;
  readonly protocol: string | undefined;
}

const FIRST_HOST = 20;
const TV_PORT = 52817;

const tvs = new Map<string, FakeTv>();
const listeners = new Set<() => void>();
let services: Service[] = [];
let nextHost = FIRST_HOST;

function serviceOf(tv: FakeTv): Service {
  return {
    name: tv.name,
    fullName: `${tv.name}._sinkplane._tcp.local.`,
    host: `${tv.id}.local.`,
    port: tv.port,
    addresses: [tv.host],
    ipv4: [tv.host],
    ipv6: [],
    txt: { v: tv.txtVersion, id: tv.id },
  };
}

function advertise(): void {
  services = [...tvs.values()].map(serviceOf);
  for (const listener of [...listeners]) {
    listener();
  }
}

function statusOf(tv: FakeTv): CompanionResponse {
  const code = tv.signedIn ? null : tv.userCode;
  return {
    type: 'status',
    name: tv.name,
    signedIn: tv.signedIn,
    signIn: code === null ? null : { userCode: code, expiresInSeconds: tv.expiresInSeconds },
    features: tv.features,
  };
}

/** A signed-in TV's answer to `play` or `queue`. */
function actOn(tv: FakeTv, type: 'play' | 'queue', postId: string): CompanionResponse {
  if (type === 'play') {
    tv.plays.push(postId);
    return { type: 'ok' };
  }
  if (!tv.features.includes('queue')) {
    return { type: 'error', code: 'bad-request' };
  }
  if (tv.queueError !== null) {
    return { type: 'error', code: tv.queueError };
  }
  tv.queued.push(postId);
  return { type: 'ok' };
}

function responseTo(tv: FakeTv, line: string): CompanionResponse {
  const decoded = decodeCompanionRequest(line);
  if ('error' in decoded) {
    return { type: 'error', code: decoded.error };
  }
  if (decoded.request.type === 'status') {
    return statusOf(tv);
  }
  if (!tv.signedIn) {
    return { type: 'error', code: 'signed-out' };
  }
  return actOn(tv, decoded.request.type, decoded.request.postId);
}

export const mockLan = {
  /** Scans running now (an enabled `useZeroconf`). */
  activeScans: 0,
  lastScan: null as ScanOptions | null,
  /** Reported by running scans (e.g. local network access denied). */
  scanError: null as ZeroconfError | null,
  /** Connections the phone opened, as `host:port`. */
  connections: [] as string[],

  addTv(options: FakeTvOptions = {}): FakeTv {
    const id = options.id ?? `tv-${String(tvs.size + 1)}`;
    const tv: FakeTv = {
      name: 'Living Room',
      host: `192.168.1.${String(nextHost++)}`,
      port: TV_PORT,
      signedIn: false,
      userCode: 'MKCB-YRWE',
      expiresInSeconds: 600,
      txtVersion: '1',
      reachable: true,
      answers: true,
      rawReply: null,
      holdReplies: false,
      features: ['queue'],
      queueError: null,
      ...options,
      id,
      requests: [],
      plays: [],
      queued: [],
      held: [],
    };
    tvs.set(id, tv);
    advertise();
    return tv;
  },
  /** The TV stops advertising (and answering). */
  removeTv(id: string): void {
    tvs.delete(id);
    advertise();
  },
  /** Changes a TV; scans see the new name, address or TXT record. */
  update(id: string, changes: FakeTvOptions): void {
    const tv = tvs.get(id);
    if (tv !== undefined) {
      Object.assign(tv, changes);
      advertise();
    }
  },
  /** Delivers the answers a `holdReplies` TV kept back, in order. */
  release(id: string): void {
    const tv = tvs.get(id);
    for (const deliver of tv?.held.splice(0) ?? []) {
      deliver();
    }
  },
  /** The TV listening at `host:port`, if it accepts connections. */
  connect(host: string, port: number): FakeTv | undefined {
    mockLan.connections.push(`${host}:${String(port)}`);
    return [...tvs.values()].find((tv) => tv.host === host && tv.port === port && tv.reachable);
  },
  /** The TV's reply to one request line, `null` when it doesn't answer. */
  answer(tv: FakeTv, line: string): string | null {
    tv.requests.push(line);
    if (!tv.answers) {
      return null;
    }
    return tv.rawReply ?? encodeCompanionMessage(responseTo(tv, line));
  },
  services: (): Service[] => services,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  reset(): void {
    tvs.clear();
    listeners.clear();
    services = [];
    nextHost = FIRST_HOST;
    mockLan.activeScans = 0;
    mockLan.lastScan = null;
    mockLan.scanError = null;
    mockLan.connections = [];
  },
};
