/**
 * `react-native-tcp-socket` client sockets on the fake network (`@test/mocks/lan`): connecting to a
 * TV's advertised address reaches it, and its answer comes back in two `data` chunks followed by
 * `close`, all asynchronously (registered with `jest.mock` in the suites' setup files, which make
 * `tcpSocket` the default export).
 */
import { mockLan, type FakeTv } from '@test/mocks/lan';

type Listener = (...args: unknown[]) => void;

const later = (callback: () => void): void => {
  void Promise.resolve().then(callback);
};

export class MockTcpSocket {
  destroyed = false;
  encoding: string | undefined;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(private readonly tv: FakeTv | undefined) {}

  on(event: string, listener: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    if (this.destroyed) {
      return;
    }
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args);
    }
  }

  setEncoding(encoding: string): this {
    this.encoding = encoding;
    return this;
  }

  write(data: string): boolean {
    const { tv } = this;
    if (tv === undefined) {
      return false;
    }
    const reply = mockLan.answer(tv, data.replace(/\n$/, ''));
    if (reply !== null) {
      const half = Math.ceil(reply.length / 2);
      const deliver = (): void => {
        later(() => {
          this.emit('data', reply.slice(0, half));
          this.emit('data', reply.slice(half));
          this.emit('close', false);
        });
      };
      if (tv.holdReplies) {
        tv.held.push(deliver);
      } else {
        deliver();
      }
    }
    return true;
  }

  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

export function createConnection(
  options: { host?: string; port: number },
  onConnect: () => void,
): MockTcpSocket {
  const tv = mockLan.connect(options.host ?? 'localhost', options.port);
  const socket = new MockTcpSocket(tv);
  later(() => {
    if (tv === undefined) {
      socket.emit('error', new Error('connect ECONNREFUSED'));
      socket.emit('close', true);
    } else if (!socket.destroyed) {
      onConnect();
    }
  });
  return socket;
}

/** The module's default export (`jest.mock` factories set it as `default`). */
export const tcpSocket = { createConnection, connect: createConnection };
