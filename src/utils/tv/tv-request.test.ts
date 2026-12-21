import { mockLan } from '@test/mocks/lan';
import { MockTcpSocket as TcpSocketMockClass } from '@test/mocks/react-native-tcp-socket';
import type * as TcpSocketMock from '@test/mocks/react-native-tcp-socket';

import { fetchTvStatus, playOnTv, requestTv, TvRequestError } from '@/utils/tv/tv-request';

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

describe('fetchTvStatus', () => {
  it("returns a signed-out TV's name and the code it shows", async () => {
    const tv = mockLan.addTv({ name: 'Den', userCode: 'ABCD-EFGH', expiresInSeconds: 420 });

    await expect(fetchTvStatus(address(tv))).resolves.toEqual({
      type: 'status',
      name: 'Den',
      signedIn: false,
      signIn: { userCode: 'ABCD-EFGH', expiresInSeconds: 420 },
      features: ['queue'],
    });
    expect(tv.requests).toEqual(['{"v":1,"type":"status"}']);
  });

  it('returns a signed-in TV without a code', async () => {
    const tv = mockLan.addTv({ signedIn: true });

    await expect(fetchTvStatus(address(tv))).resolves.toMatchObject({
      signedIn: true,
      signIn: null,
    });
  });

  it('connects to the TV over UTF-8 and drops the connection after the answer', async () => {
    const tv = mockLan.addTv();
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');

    await fetchTvStatus(address(tv));

    expect(createConnection).toHaveBeenCalledWith(
      { host: tv.host, port: tv.port, connectTimeout: 4000 },
      expect.any(Function),
    );
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;
    expect(socket.encoding).toBe('utf8');
    expect(socket.destroyed).toBe(true);
  });

  it('fails as bad-response when the TV answers something other than its status', async () => {
    const tv = mockLan.addTv({ rawReply: '{"v":1,"type":"ok"}\n' });

    expect((await rejection(fetchTvStatus(address(tv)))).code).toBe('bad-response');
  });

  it('fails with the TV error code when the TV answers with an error', async () => {
    const tv = mockLan.addTv({ rawReply: '{"v":1,"type":"error","code":"unsupported-version"}\n' });

    const error = await rejection(fetchTvStatus(address(tv)));

    expect(error.code).toBe('unsupported-version');
    expect(error.name).toBe('TvRequestError');
    expect(error.message).toBe('TV request failed: unsupported-version');
  });
});

describe('playOnTv', () => {
  it('asks a signed-in TV to open the post', async () => {
    const tv = mockLan.addTv({ signedIn: true });

    await playOnTv(address(tv), 'post-123');

    expect(tv.plays).toEqual(['post-123']);
    expect(tv.requests).toEqual(['{"v":1,"type":"play","postId":"post-123"}']);
  });

  it('fails as signed-out when the TV is signed out', async () => {
    const tv = mockLan.addTv({ signedIn: false });

    expect((await rejection(playOnTv(address(tv), 'post-123'))).code).toBe('signed-out');
    expect(tv.plays).toEqual([]);
  });

  it('fails as bad-response when the TV answers with its status', async () => {
    const tv = mockLan.addTv({
      rawReply: '{"v":1,"type":"status","name":"Den","signedIn":true,"signIn":null}\n',
    });

    expect((await rejection(playOnTv(address(tv), 'post-123'))).code).toBe('bad-response');
  });
});

describe('requestTv', () => {
  it('fails as unreachable when nothing listens at the address', async () => {
    expect(
      (await rejection(requestTv({ host: 'nothing-here.local', port: 1 }, { type: 'status' })))
        .code,
    ).toBe('unreachable');
  });

  it('fails as unreachable when the TV refuses the connection', async () => {
    const tv = mockLan.addTv({ reachable: false });

    expect((await rejection(requestTv(address(tv), { type: 'status' }))).code).toBe('unreachable');
  });

  it("settles on the TV's answer, not the close that follows it", async () => {
    const tv = mockLan.addTv({ name: 'Den' });

    await expect(fetchTvStatus(address(tv))).resolves.toMatchObject({ name: 'Den' });
  });

  it('settles once: a late error after the answer does not fail the request', async () => {
    const tv = mockLan.addTv();
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');
    const outcome = fetchTvStatus(address(tv));
    // The mock answers asynchronously (a microtask after connect); let it land.
    await Promise.resolve();
    await Promise.resolve();
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;
    await expect(outcome).resolves.toMatchObject({ type: 'status' });
    expect(socket.destroyed).toBe(true);

    // Replay an error on the destroyed socket, the way a half-closed connection could.
    socket.emit('error', new Error('ECONNRESET'));

    await expect(Promise.resolve(outcome)).resolves.toMatchObject({ type: 'status' });
  });

  it('drops the socket when the TV errors mid-answer', async () => {
    const tv = mockLan.addTv({ rawReply: '{"v":1,"type":"ok"}\n' });
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');
    const outcome = fetchTvStatus(address(tv));
    await Promise.resolve();
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;

    // Replace the data listener's behaviour: error before any data arrives.
    socket.emit('error', new Error('ECONNRESET'));

    expect((await rejection(outcome)).code).toBe('no-answer');
    expect(socket.destroyed).toBe(true);
  });

  it('fails as bad-response on an unreadable answer', async () => {
    const tv = mockLan.addTv({ rawReply: 'not json\n' });

    expect((await rejection(requestTv(address(tv), { type: 'status' }))).code).toBe('bad-response');
  });

  it('fails as bad-response when the answer has no line end and outgrows a line', async () => {
    const tv = mockLan.addTv({ rawReply: 'x'.repeat(5000) });

    expect((await rejection(requestTv(address(tv), { type: 'status' }))).code).toBe('bad-response');
  });

  it('fails as bad-response when a complete answer line is longer than a line may be', async () => {
    const padded = `{"v":1,"type":"status","name":"Den","signedIn":true,"signIn":null}${' '.repeat(6000)}\n`;
    const tv = mockLan.addTv({ rawReply: padded });

    expect((await rejection(requestTv(address(tv), { type: 'status' }))).code).toBe('bad-response');
  });

  it('fails as no-answer when the TV closes the connection without an answer', async () => {
    const tv = mockLan.addTv({ rawReply: '' });

    expect((await rejection(requestTv(address(tv), { type: 'status' }))).code).toBe('no-answer');
  });

  it('fails as soon as the TV closes the connection without an answer', async () => {
    jest.useFakeTimers();
    try {
      const tv = mockLan.addTv({ rawReply: '' });
      const outcome = rejection(requestTv(address(tv), { type: 'status' }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(1000);

      expect((await outcome).code).toBe('no-answer');
    } finally {
      jest.useRealTimers();
    }
  });

  it('drops the socket once, and its timeout, when the answer arrives', async () => {
    jest.useFakeTimers();
    try {
      const tv = mockLan.addTv();
      const destroy = jest.spyOn(TcpSocketMockClass.prototype, 'destroy');
      const outcome = fetchTvStatus(address(tv));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await outcome;
      await Promise.resolve();

      expect(destroy).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('settles once: a close replayed after the answer does not drop the socket again', async () => {
    const tv = mockLan.addTv();
    const tcp = jest.requireMock<{ default: typeof TcpSocketMock.tcpSocket }>(
      'react-native-tcp-socket',
    );
    const createConnection = jest.spyOn(tcp.default, 'createConnection');
    const destroy = jest.spyOn(TcpSocketMockClass.prototype, 'destroy');
    await fetchTvStatus(address(tv));
    const socket = createConnection.mock.results[0]?.value as TcpSocketMock.MockTcpSocket;

    socket.destroyed = false;
    socket.emit('close', false);

    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('gives up after 4 seconds without an answer', async () => {
    jest.useFakeTimers();
    try {
      const tv = mockLan.addTv({ answers: false });
      const outcome = rejection(requestTv(address(tv), { type: 'status' }));
      await Promise.resolve();
      jest.advanceTimersByTime(3999);
      let settled = false;
      void outcome.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      jest.advanceTimersByTime(1);

      expect((await outcome).code).toBe('no-answer');
      expect(tv.requests).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
