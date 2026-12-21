import TcpSocket from 'react-native-tcp-socket';

import {
  createLineReader,
  decodeCompanionResponse,
  encodeCompanionMessage,
  type CompanionErrorCode,
  type CompanionRequest,
  type CompanionResponse,
  type TvStatus,
} from '@/shared';

/** Where a Sinkplane TV listens (from its Bonjour advertisement). */
export interface TvAddress {
  readonly host: string;
  readonly port: number;
}

/** How long one exchange with a TV may take, connecting included. */
const REQUEST_TIMEOUT_MS = 4000;

type TvSocket = ReturnType<typeof TcpSocket.createConnection>;
type Settle = (result: CompanionResponse | Error) => void;

/**
 * Why a request failed: no connection (`unreachable`), a request sent but never answered
 * (`no-answer`: the TV may have acted on it), an unreadable answer, or the TV's own error code.
 */
export class TvRequestError extends Error {
  readonly code: CompanionErrorCode | 'unreachable' | 'no-answer' | 'bad-response';

  constructor(code: TvRequestError['code']) {
    super(`TV request failed: ${code}`);
    this.name = 'TvRequestError';
    this.code = code;
  }
}

/** Settles the request once (the first answer, error, close or timeout wins) and drops the socket. */
function settleOnce(
  socket: TvSocket,
  resolve: (response: CompanionResponse) => void,
  reject: (error: Error) => void,
): Settle {
  let settled = false;
  return (result) => {
    if (settled) {
      return;
    }
    settled = true;
    socket.destroy();
    if (result instanceof Error) {
      reject(result);
    } else {
      resolve(result);
    }
  };
}

/** Whether the request line went out: from then on, losing the connection means no answer. */
interface Exchange {
  sent: boolean;
}

function lostError(exchange: Exchange): TvRequestError {
  return new TvRequestError(exchange.sent ? 'no-answer' : 'unreachable');
}

/** Reads the TV's one-line answer; a closed or failed connection before it is a lost exchange. */
function listen(socket: TvSocket, exchange: Exchange, settle: Settle): void {
  const read = createLineReader((line) => {
    settle(decodeCompanionResponse(line) ?? new TvRequestError('bad-response'));
  });
  socket.setEncoding('utf8');
  socket.on('data', (data) => {
    if (!read(String(data))) {
      settle(new TvRequestError('bad-response'));
    }
  });
  socket.on('error', () => {
    settle(lostError(exchange));
  });
  socket.on('close', () => {
    settle(lostError(exchange));
  });
}

/** Sends one request to a TV and resolves with its answer (the protocol has one exchange per connection). */
export function requestTv(
  address: TvAddress,
  request: CompanionRequest,
): Promise<CompanionResponse> {
  return new Promise((resolve, reject) => {
    const exchange: Exchange = { sent: false };
    const socket = TcpSocket.createConnection(
      { host: address.host, port: address.port, connectTimeout: REQUEST_TIMEOUT_MS },
      () => {
        socket.write(encodeCompanionMessage(request));
        exchange.sent = true;
      },
    );
    const settle = settleOnce(socket, resolve, reject);
    const timer = setTimeout(() => {
      settle(lostError(exchange));
    }, REQUEST_TIMEOUT_MS);
    listen(socket, exchange, (result) => {
      clearTimeout(timer);
      settle(result);
    });
  });
}

function errorOf(response: CompanionResponse): TvRequestError {
  return new TvRequestError(response.type === 'error' ? response.code : 'bad-response');
}

/** The TV's name, whether it is signed in and, while signed out, the sign-in code it shows. */
export async function fetchTvStatus(address: TvAddress): Promise<TvStatus> {
  const response = await requestTv(address, { type: 'status' });
  if (response.type !== 'status') {
    throw errorOf(response);
  }
  return response;
}

/** Sends a request the TV answers with `ok` (anything else rejects with a `TvRequestError`). */
async function requestOk(address: TvAddress, request: CompanionRequest): Promise<void> {
  const response = await requestTv(address, request);
  if (response.type !== 'ok') {
    throw errorOf(response);
  }
}

/** Opens post `postId` on the TV (it must be signed in). */
export function playOnTv(address: TvAddress, postId: string): Promise<void> {
  return requestOk(address, { type: 'play', postId });
}

/**
 * Adds post `postId` to the end of the TV's play queue (it must be signed in and list the `queue`
 * feature). The TV loads the post with its own account first: `unavailable` when it can't.
 */
export function queueOnTv(address: TvAddress, postId: string): Promise<void> {
  return requestOk(address, { type: 'queue', postId });
}
