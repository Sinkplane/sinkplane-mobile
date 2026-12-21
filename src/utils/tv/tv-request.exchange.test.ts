import { mockLan } from '@test/mocks/lan';
import type * as TcpSocketMock from '@test/mocks/react-native-tcp-socket';

import { fetchTvStatus, playOnTv, queueOnTv, TvRequestError } from '@/utils/tv/tv-request';

const address = (tv: { host: string; port: number }) => ({ host: tv.host, port: tv.port });

async function rejection(promise: Promise<unknown>): Promise<TvRequestError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof TvRequestError)) {
    throw new Error(`expected a TvRequestError, got ${String(error)}`);
  }
  return error;
}

interface TvAddressLike {
  host: string;
  port: number;
}

const EXCHANGES: readonly (readonly [string, (a: TvAddressLike) => Promise<unknown>])[] = [
  ['status', (a) => fetchTvStatus(a)],
  ['play', (a) => playOnTv(a, 'post-1')],
  ['queue', (a) => queueOnTv(a, 'post-1')],
];

describe.each(EXCHANGES)('%s: where the request got to', (_name, exchange) => {
  it('is unreachable when the TV refuses the connection', async () => {
    const tv = mockLan.addTv({ signedIn: true, reachable: false });

    expect((await rejection(exchange(address(tv)))).code).toBe('unreachable');
  });

  it('is unreachable when nothing listens at the address', async () => {
    expect((await rejection(exchange({ host: 'nothing-here.local', port: 1 }))).code).toBe(
      'unreachable',
    );
  });

  it('is no-answer when the TV got the request and closed without answering', async () => {
    const tv = mockLan.addTv({ signedIn: true, rawReply: '' });

    expect((await rejection(exchange(address(tv)))).code).toBe('no-answer');
    expect(tv.requests).toHaveLength(1);
  });

  it('is no-answer when the TV got the request and the connection errored', async () => {
    const tv = mockLan.addTv({ signedIn: true, holdReplies: true });
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');
    const outcome = rejection(exchange(address(tv)));
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;

    socket.emit('error', new Error('ECONNRESET'));

    expect((await outcome).code).toBe('no-answer');
    expect(tv.requests).toHaveLength(1);
  });

  it('is no-answer when the TV got the request and stays silent for 4 seconds', async () => {
    jest.useFakeTimers();
    try {
      const tv = mockLan.addTv({ signedIn: true, answers: false });
      const outcome = rejection(exchange(address(tv)));
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(4000);

      expect((await outcome).code).toBe('no-answer');
    } finally {
      jest.useRealTimers();
    }
  });

  it('is unreachable when the connection errors before the request went out', async () => {
    const tv = mockLan.addTv({ signedIn: true });
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');
    const outcome = rejection(exchange(address(tv)));
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;

    socket.emit('error', new Error('ETIMEDOUT'));

    expect((await outcome).code).toBe('unreachable');
    expect(tv.requests).toEqual([]);
  });
});

describe('queueOnTv', () => {
  it('asks a signed-in TV to add the post to its queue', async () => {
    const tv = mockLan.addTv({ signedIn: true });

    await queueOnTv(address(tv), 'post-123');

    expect(tv.queued).toEqual(['post-123']);
    expect(tv.plays).toEqual([]);
    expect(tv.requests).toEqual(['{"v":1,"type":"queue","postId":"post-123"}']);
  });

  it('fails as signed-out when the TV is signed out', async () => {
    const tv = mockLan.addTv({ signedIn: false });

    expect((await rejection(queueOnTv(address(tv), 'post-123'))).code).toBe('signed-out');
    expect(tv.queued).toEqual([]);
  });

  it("fails as unavailable when the TV can't load the post", async () => {
    const tv = mockLan.addTv({ signedIn: true, queueError: 'unavailable' });

    expect((await rejection(queueOnTv(address(tv), 'post-123'))).code).toBe('unavailable');
    expect(tv.queued).toEqual([]);
  });

  it('fails as bad-request on a TV without the play queue', async () => {
    const tv = mockLan.addTv({ signedIn: true, features: [] });

    expect((await rejection(queueOnTv(address(tv), 'post-123'))).code).toBe('bad-request');
    expect(tv.queued).toEqual([]);
  });

  it('fails as bad-response when the TV answers with its status', async () => {
    const tv = mockLan.addTv({
      rawReply:
        '{"v":1,"type":"status","name":"Den","signedIn":true,"signIn":null,"features":["queue"]}\n',
    });

    expect((await rejection(queueOnTv(address(tv), 'post-123'))).code).toBe('bad-response');
  });

  it('fails as unreachable when the TV refuses the connection', async () => {
    const tv = mockLan.addTv({ reachable: false });

    expect((await rejection(queueOnTv(address(tv), 'post-123'))).code).toBe('unreachable');
  });
});
