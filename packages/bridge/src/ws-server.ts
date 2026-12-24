import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer, type Server, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { DEFAULT_BRIDGE_HOST, DEFAULT_BRIDGE_PORT } from '@message-browser/shared';

// RFC 6455 Section 1.3 magic GUID
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MAX_HTTP_HEADER_BYTES = 16 * 1024;
export const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024; // 16 MiB

export const WS_OPCODES = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
} as const;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const RESERVED_WIRE_CLOSE_CODES = new Set([1005, 1006, 1015]);

export interface HttpUpgradeRequest {
  method: string;
  url: string;
  httpVersion: string;
  headers: Record<string, string | undefined>;
  remoteAddress: string | undefined;
}

export interface DecodedFrame {
  fin: boolean;
  opcode: number;
  masked: boolean;
  payload: Buffer;
}

export interface DecodeFramesResult {
  frames: DecodedFrame[];
  remaining: Buffer;
  error?: {
    code: number;
    reason: string;
  };
}

export interface DecodeFramesOptions {
  maxPayloadBytes?: number;
}

/**
 * Constant-time token comparison using SHA-256 digests + timingSafeEqual.
 * Never throws on mismatched string lengths.
 */
export function safeTokenEqual(provided: string, expected: string): boolean {
  const providedHash = createHash('sha256').update(provided, 'utf8').digest();
  const expectedHash = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedHash, expectedHash);
}

/**
 * Computes RFC 6455 Sec-WebSocket-Accept header value from Sec-WebSocket-Key.
 */
export function computeWebSocketAccept(key: string): string {
  return createHash('sha1')
    .update(key + WS_GUID, 'utf8')
    .digest('base64');
}

/**
 * Encodes an unmasked server-to-client RFC 6455 WebSocket frame.
 */
export function encodeFrame(opcode: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const len = payload.length;
  let headerLen = 2;

  if (len >= 126 && len <= 0xffff) {
    headerLen = 4;
  } else if (len > 0xffff) {
    headerLen = 10;
  }

  const frame = Buffer.allocUnsafe(headerLen + len);
  frame[0] = 0x80 | (opcode & 0x0f); // FIN=1, RSV=0

  if (len < 126) {
    frame[1] = len;
  } else if (len <= 0xffff) {
    frame[1] = 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
  }

  if (len > 0) {
    payload.copy(frame, headerLen);
  }

  return frame;
}

/**
 * Decodes zero or more RFC 6455 frames from a raw TCP buffer, returning
 * decoded frames and any trailing incomplete bytes.
 */
export function decodeFrames(
  buffer: Buffer,
  options: DecodeFramesOptions = {},
): DecodeFramesResult {
  const maxPayloadBytes = options.maxPayloadBytes ?? MAX_WS_FRAME_BYTES;
  const frames: DecodedFrame[] = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset]!;
    const b1 = buffer[offset + 1]!;

    const fin = (b0 & 0x80) !== 0;
    const rsv = b0 & 0x70;
    const opcode = b0 & 0x0f;

    if (rsv !== 0) {
      return {
        frames,
        remaining: Buffer.alloc(0),
        error: { code: 1002, reason: 'Non-zero RSV bits are not supported' },
      };
    }

    const masked = (b1 & 0x80) !== 0;
    const lenCode = b1 & 0x7f;

    let cursor = offset + 2;
    let payloadLen = 0;

    if (lenCode <= 125) {
      payloadLen = lenCode;
    } else if (lenCode === 126) {
      if (cursor + 2 > buffer.length) {
        break;
      }
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else {
      if (cursor + 8 > buffer.length) {
        break;
      }
      const bigLen = buffer.readBigUInt64BE(cursor);
      cursor += 8;
      if (bigLen > BigInt(maxPayloadBytes)) {
        return {
          frames,
          remaining: Buffer.alloc(0),
          error: { code: 1009, reason: 'Frame payload exceeds maximum allowed size' },
        };
      }
      payloadLen = Number(bigLen);
    }

    const isControl = opcode >= 0x8;
    if (isControl) {
      if (!fin) {
        return {
          frames,
          remaining: Buffer.alloc(0),
          error: { code: 1002, reason: 'Control frames must not be fragmented' },
        };
      }
      if (payloadLen > 125) {
        return {
          frames,
          remaining: Buffer.alloc(0),
          error: { code: 1002, reason: 'Control frame payload exceeds 125 bytes' },
        };
      }
    }

    if (payloadLen > maxPayloadBytes) {
      return {
        frames,
        remaining: Buffer.alloc(0),
        error: { code: 1009, reason: 'Frame payload exceeds maximum allowed size' },
      };
    }

    const maskLen = masked ? 4 : 0;
    const frameEnd = cursor + maskLen + payloadLen;
    if (frameEnd > buffer.length) {
      break;
    }

    let payload: Buffer;
    if (masked) {
      const m0 = buffer[cursor]!;
      const m1 = buffer[cursor + 1]!;
      const m2 = buffer[cursor + 2]!;
      const m3 = buffer[cursor + 3]!;
      const mask = [m0, m1, m2, m3] as const;
      const dataStart = cursor + 4;
      payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[dataStart + i]! ^ mask[i & 3]!;
      }
    } else {
      payload = Buffer.from(buffer.subarray(cursor, frameEnd));
    }

    frames.push({ fin, opcode, masked, payload });
    offset = frameEnd;
  }

  const remaining = offset === 0 ? buffer : Buffer.from(buffer.subarray(offset));
  return { frames, remaining };
}

export class WsClient {
  public readonly id: string;
  public readonly remoteAddress: string | undefined;

  private readonly socket: Duplex;
  private _isOpen = true;
  private closeSent = false;

  public constructor(socket: Duplex, remoteAddress?: string) {
    this.id = randomUUID();
    this.socket = socket;
    this.remoteAddress = remoteAddress;
  }

  public get isOpen(): boolean {
    return this._isOpen && !this.socket.destroyed && this.socket.writable;
  }

  /** @internal */
  public markClosed(): void {
    this._isOpen = false;
  }

  public sendText(text: string): boolean {
    if (!this.isOpen) {
      return false;
    }
    const payload = Buffer.from(text, 'utf8');
    return this.writeRaw(encodeFrame(WS_OPCODES.TEXT, payload));
  }

  public sendBinary(data: Buffer): boolean {
    if (!this.isOpen) {
      return false;
    }
    return this.writeRaw(encodeFrame(WS_OPCODES.BINARY, data));
  }

  public ping(data?: Buffer): boolean {
    if (!this.isOpen) {
      return false;
    }
    const payload = data ? data.subarray(0, 125) : Buffer.alloc(0);
    return this.writeRaw(encodeFrame(WS_OPCODES.PING, payload));
  }

  public pong(data?: Buffer): boolean {
    if (!this.isOpen) {
      return false;
    }
    const payload = data ? data.subarray(0, 125) : Buffer.alloc(0);
    return this.writeRaw(encodeFrame(WS_OPCODES.PONG, payload));
  }

  public close(code = 1000, reason = ''): void {
    if (this.closeSent) {
      if (!this.socket.destroyed) {
        this.socket.end();
      }
      this._isOpen = false;
      return;
    }

    this.closeSent = true;
    const wireCode = RESERVED_WIRE_CLOSE_CODES.has(code) ? 1000 : code;
    const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(wireCode, 0);
    reasonBuf.copy(payload, 2);

    if (!this.socket.destroyed && this.socket.writable) {
      try {
        this.socket.write(encodeFrame(WS_OPCODES.CLOSE, payload));
        this.socket.end();
      } catch {
        this.socket.destroy();
      }
    }
    this._isOpen = false;
  }

  public terminate(): void {
    this._isOpen = false;
    this.closeSent = true;
    if (!this.socket.destroyed) {
      this.socket.destroy();
    }
  }

  private writeRaw(frame: Buffer): boolean {
    try {
      this.socket.write(frame);
      return true;
    } catch {
      this._isOpen = false;
      return false;
    }
  }
}

export interface LocalWebSocketServerOptions {
  host?: string;
  port?: number;
  allowNonLoopback?: boolean;
  token?: string;
  maxPayloadBytes?: number;
  getHealthExtra?: () => Record<string, unknown>;
  onConnection?: (client: WsClient, req: HttpUpgradeRequest) => void;
  onMessage?: (client: WsClient, message: string) => void;
  onBinary?: (client: WsClient, data: Buffer) => void;
  onClose?: (client: WsClient, code: number, reason: string) => void;
  onPong?: (client: WsClient, data: Buffer) => void;
  onError?: (error: Error, client?: WsClient) => void;
}

interface AuthResult {
  authorized: boolean;
  matchedProtocol?: string;
}

function parseHttpRequestHead(
  headText: string,
  remoteAddress: string | undefined,
): HttpUpgradeRequest | null {
  const lines = headText.split('\r\n');
  const requestLine = lines[0];
  if (!requestLine) {
    return null;
  }

  const parts = requestLine.split(' ');
  const method = parts[0];
  const url = parts[1];
  const httpPart = parts[2];
  if (!method || !url || !httpPart || !httpPart.startsWith('HTTP/')) {
    return null;
  }

  const headers: Record<string, string | undefined> = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) {
      continue;
    }
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    const existing = headers[key];
    headers[key] = existing !== undefined ? `${existing}, ${val}` : val;
  }

  return {
    method: method.toUpperCase(),
    url,
    httpVersion: httpPart.slice('HTTP/'.length),
    headers,
    remoteAddress,
  };
}

function writeHttpResponse(
  socket: Duplex,
  statusCode: number,
  statusText: string,
  contentType: string,
  body: string,
  extraHeaders?: Record<string, string>,
): void {
  if (!socket.destroyed && socket.writable) {
    try {
      const headers = [`HTTP/1.1 ${statusCode} ${statusText}`];
      if (contentType) {
        headers.push(`Content-Type: ${contentType}`);
      }
      headers.push('Cache-Control: no-store');
      if (extraHeaders) {
        for (const [key, value] of Object.entries(extraHeaders)) {
          headers.push(`${key}: ${value}`);
        }
      }
      if (statusCode !== 204) {
        headers.push(`Content-Length: ${Buffer.byteLength(body)}`);
      }
      headers.push('Connection: close');
      socket.write(
        `${headers.join('\r\n')}\r\n\r\n${statusCode === 204 ? '' : body}`,
      );
      socket.end();
    } catch {
      if (!socket.destroyed) {
        socket.destroy();
      }
    }
  }
}

export class LocalWebSocketServer extends EventEmitter {
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly token: string | undefined;
  private readonly maxPayloadBytes: number;
  private readonly getHealthExtra: (() => Record<string, unknown>) | undefined;
  private readonly callbacks: {
    onConnection?: (client: WsClient, req: HttpUpgradeRequest) => void;
    onMessage?: (client: WsClient, message: string) => void;
    onBinary?: (client: WsClient, data: Buffer) => void;
    onClose?: (client: WsClient, code: number, reason: string) => void;
    onPong?: (client: WsClient, data: Buffer) => void;
    onError?: (error: Error, client?: WsClient) => void;
  };

  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  private readonly clients = new Map<string, WsClient>();
  private startedAt = 0;
  private boundAddress: { host: string; port: number } | null = null;

  public constructor(options: LocalWebSocketServerOptions = {}) {
    super();

    const host = options.host ?? DEFAULT_BRIDGE_HOST;
    const allowNonLoopback = options.allowNonLoopback ?? false;
    if (!allowNonLoopback && !LOOPBACK_HOSTS.has(host)) {
      throw new Error(
        `Refusing to bind LocalWebSocketServer to non-loopback host "${host}". Use 127.0.0.1 or set allowNonLoopback: true.`,
      );
    }

    this.host = host;
    this.requestedPort = options.port ?? DEFAULT_BRIDGE_PORT;
    this.token = options.token && options.token.length > 0 ? options.token : undefined;
    this.maxPayloadBytes = options.maxPayloadBytes ?? MAX_WS_FRAME_BYTES;
    this.getHealthExtra = options.getHealthExtra;
    this.callbacks = {
      onConnection: options.onConnection,
      onMessage: options.onMessage,
      onBinary: options.onBinary,
      onClose: options.onClose,
      onPong: options.onPong,
      onError: options.onError,
    };
  }

  public async start(): Promise<{ host: string; port: number }> {
    if (this.server && this.boundAddress) {
      return this.boundAddress;
    }

    const server = createServer((socket) => {
      this.handleRawSocket(socket);
    });

    server.on('error', (err) => {
      this.dispatchError(err);
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(this.requestedPort, this.host);
    });

    const addr = server.address();
    const port =
      addr && typeof addr === 'object' ? addr.port : this.requestedPort;

    this.server = server;
    this.startedAt = Date.now();
    this.boundAddress = { host: this.host, port };
    return this.boundAddress;
  }

  public async stop(): Promise<void> {
    for (const client of this.clients.values()) {
      client.close(1001, 'Server shutting down');
      client.terminate();
    }
    this.clients.clear();

    for (const socket of this.sockets) {
      if (!socket.destroyed) {
        socket.destroy();
      }
    }
    this.sockets.clear();

    const server = this.server;
    this.server = null;
    this.boundAddress = null;

    if (!server) {
      return;
    }

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  public getClients(): WsClient[] {
    return Array.from(this.clients.values()).filter((c) => c.isOpen);
  }

  public getAddress(): { host: string; port: number } | null {
    return this.boundAddress;
  }

  private handleRawSocket(socket: Socket): void {
    socket.setNoDelay(true);
    this.sockets.add(socket);

    socket.once('close', () => {
      this.sockets.delete(socket);
    });

    let headerBuf: Buffer = Buffer.alloc(0);
    let handled = false;

    const onErrorBeforeUpgrade = (err: Error) => {
      this.dispatchError(err);
    };

    const onDataBeforeUpgrade = (chunk: Buffer | string) => {
      if (handled) {
        return;
      }

      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      headerBuf = headerBuf.length === 0 ? buf : Buffer.concat([headerBuf, buf]);

      const headerEnd = headerBuf.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        if (headerBuf.length > MAX_HTTP_HEADER_BYTES) {
          handled = true;
          socket.off('data', onDataBeforeUpgrade);
          writeHttpResponse(
            socket,
            431,
            'Request Header Fields Too Large',
            'text/plain; charset=utf-8',
            'Request headers too large',
          );
        }
        return;
      }

      handled = true;
      socket.off('data', onDataBeforeUpgrade);

      const headText = headerBuf.subarray(0, headerEnd).toString('latin1');
      const trailing = headerBuf.subarray(headerEnd + 4);
      const req = parseHttpRequestHead(headText, socket.remoteAddress);

      if (!req) {
        writeHttpResponse(
          socket,
          400,
          'Bad Request',
          'text/plain; charset=utf-8',
          'Malformed HTTP request',
        );
        return;
      }

      const upgradeHeader = req.headers['upgrade'];
      if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
        this.handleUpgrade(req, socket, trailing, onErrorBeforeUpgrade);
        return;
      }

      this.handleHttpRequest(req, socket);
    };

    socket.on('error', onErrorBeforeUpgrade);
    socket.on('data', onDataBeforeUpgrade);
  }

  private handleHttpRequest(req: HttpUpgradeRequest, socket: Socket): void {
    const urlPath = req.url.split('?')[0] ?? '/';

    if (req.method === 'OPTIONS' && urlPath === '/health') {
      writeHttpResponse(socket, 204, 'No Content', '', '', {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/health') {
      const uptimeSec =
        this.startedAt > 0
          ? Math.round(((Date.now() - this.startedAt) / 1000) * 100) / 100
          : 0;
      const extra = this.getHealthExtra ? this.getHealthExtra() : {};
      const body = JSON.stringify({
        ok: true,
        clients: this.getClients().length,
        uptimeSec,
        ...extra,
      });

      writeHttpResponse(
        socket,
        200,
        'OK',
        'application/json; charset=utf-8',
        body,
        {
          'Access-Control-Allow-Origin': '*',
        },
      );
      return;
    }

    const notFoundBody = JSON.stringify({ ok: false, error: 'Not found' });
    writeHttpResponse(
      socket,
      404,
      'Not Found',
      'application/json; charset=utf-8',
      notFoundBody,
    );
  }

  private checkAuth(req: HttpUpgradeRequest): AuthResult {
    if (!this.token) {
      return { authorized: true };
    }

    // 1. Check ?token=... query parameter
    try {
      const hostForUrl =
        this.host.includes(':') && !this.host.startsWith('[')
          ? `[${this.host}]`
          : this.host;
      const parsedUrl = new URL(req.url, `http://${hostForUrl}`);
      const queryToken = parsedUrl.searchParams.get('token');
      if (queryToken && safeTokenEqual(queryToken, this.token)) {
        return { authorized: true };
      }
    } catch {
      // Malformed URL; continue checking headers.
    }

    // 2. Check Authorization: Bearer <token>
    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string') {
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (match?.[1] && safeTokenEqual(match[1].trim(), this.token)) {
        return { authorized: true };
      }
    }

    // 3. Check Sec-WebSocket-Protocol entries (exact token or bearer.<token>)
    const protoHeader = req.headers['sec-websocket-protocol'];
    if (typeof protoHeader === 'string') {
      const candidates = protoHeader
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);

      for (const candidate of candidates) {
        if (safeTokenEqual(candidate, this.token)) {
          return { authorized: true, matchedProtocol: candidate };
        }
        if (
          candidate.startsWith('bearer.') &&
          safeTokenEqual(candidate.slice('bearer.'.length), this.token)
        ) {
          return { authorized: true, matchedProtocol: candidate };
        }
      }
    }

    return { authorized: false };
  }

  private handleUpgrade(
    req: HttpUpgradeRequest,
    socket: Socket,
    head: Buffer,
    onErrorBeforeUpgrade: (err: Error) => void,
  ): void {
    const wsKey = req.headers['sec-websocket-key'];
    if (typeof wsKey !== 'string' || wsKey.trim().length === 0) {
      writeHttpResponse(
        socket,
        400,
        'Bad Request',
        'text/plain; charset=utf-8',
        'Missing Sec-WebSocket-Key header',
      );
      return;
    }

    const wsVersion = req.headers['sec-websocket-version'];
    if (wsVersion !== undefined && wsVersion !== '13') {
      writeHttpResponse(
        socket,
        426,
        'Upgrade Required',
        'text/plain; charset=utf-8',
        'Unsupported Sec-WebSocket-Version; expected 13',
      );
      return;
    }

    const auth = this.checkAuth(req);
    if (!auth.authorized) {
      writeHttpResponse(
        socket,
        401,
        'Unauthorized',
        'text/plain; charset=utf-8',
        'Unauthorized',
      );
      return;
    }

    const accept = computeWebSocketAccept(wsKey.trim());
    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
    ];

    if (auth.matchedProtocol) {
      responseHeaders.push(`Sec-WebSocket-Protocol: ${auth.matchedProtocol}`);
    }

    socket.write(`${responseHeaders.join('\r\n')}\r\n\r\n`);

    const client = new WsClient(socket, req.remoteAddress);
    this.clients.set(client.id, client);

    socket.off('error', onErrorBeforeUpgrade);
    this.attachSocketListeners(client, socket, head);

    this.callbacks.onConnection?.(client, req);
    this.emit('connection', client, req);
  }

  private attachSocketListeners(
    client: WsClient,
    socket: Duplex,
    initialHead: Buffer,
  ): void {
    let rxBuffer: Buffer = Buffer.alloc(0);
    let fragmentOpcode: number | null = null;
    let fragmentChunks: Buffer[] = [];
    let fragmentBytes = 0;
    let closedEmitted = false;
    let closeCode = 1006;
    let closeReason = '';

    const emitCloseOnce = (code: number, reason: string) => {
      if (closedEmitted) {
        return;
      }
      closedEmitted = true;
      client.markClosed();
      this.clients.delete(client.id);
      this.callbacks.onClose?.(client, code, reason);
      this.emit('close', client, code, reason);
    };

    const failAndClose = (code: number, reason: string) => {
      closeCode = code;
      closeReason = reason;
      client.close(code, reason);
      emitCloseOnce(code, reason);
    };

    const processChunk = (chunk: Buffer) => {
      if (closedEmitted || chunk.length === 0) {
        return;
      }

      rxBuffer = rxBuffer.length === 0 ? chunk : Buffer.concat([rxBuffer, chunk]);

      const decoded = decodeFrames(rxBuffer, {
        maxPayloadBytes: this.maxPayloadBytes,
      });
      rxBuffer = decoded.remaining;

      for (const frame of decoded.frames) {
        if (closedEmitted) {
          break;
        }

        if (!frame.masked) {
          failAndClose(1002, 'Client frames must be masked');
          return;
        }

        switch (frame.opcode) {
          case WS_OPCODES.PING: {
            client.pong(frame.payload);
            break;
          }
          case WS_OPCODES.PONG: {
            this.callbacks.onPong?.(client, frame.payload);
            this.emit('pong', client, frame.payload);
            break;
          }
          case WS_OPCODES.CLOSE: {
            if (frame.payload.length === 1) {
              failAndClose(1002, 'Invalid close frame payload length');
              return;
            }

            let parsedCode = 1005;
            let parsedReason = '';
            if (frame.payload.length >= 2) {
              parsedCode = frame.payload.readUInt16BE(0);
              parsedReason = frame.payload.subarray(2).toString('utf8');
            }
            closeCode = parsedCode;
            closeReason = parsedReason;
            const echoCode = RESERVED_WIRE_CLOSE_CODES.has(parsedCode)
              ? 1000
              : parsedCode;
            client.close(echoCode, parsedReason);
            emitCloseOnce(parsedCode, parsedReason);
            break;
          }
          case WS_OPCODES.TEXT:
          case WS_OPCODES.BINARY: {
            if (fragmentOpcode !== null) {
              failAndClose(1002, 'Expected continuation frame');
              return;
            }
            if (frame.fin) {
              if (frame.opcode === WS_OPCODES.TEXT) {
                const text = frame.payload.toString('utf8');
                this.callbacks.onMessage?.(client, text);
                this.emit('message', client, text);
              } else {
                this.callbacks.onBinary?.(client, frame.payload);
                this.emit('binary', client, frame.payload);
              }
            } else {
              fragmentOpcode = frame.opcode;
              fragmentChunks = [frame.payload];
              fragmentBytes = frame.payload.length;
            }
            break;
          }
          case WS_OPCODES.CONTINUATION: {
            if (fragmentOpcode === null) {
              failAndClose(1002, 'Unexpected continuation frame');
              return;
            }
            fragmentBytes += frame.payload.length;
            if (fragmentBytes > this.maxPayloadBytes) {
              failAndClose(1009, 'Fragmented message exceeds maximum allowed size');
              return;
            }
            fragmentChunks.push(frame.payload);
            if (frame.fin) {
              const fullPayload = Buffer.concat(fragmentChunks, fragmentBytes);
              const completedOpcode = fragmentOpcode;
              fragmentOpcode = null;
              fragmentChunks = [];
              fragmentBytes = 0;

              if (completedOpcode === WS_OPCODES.TEXT) {
                const text = fullPayload.toString('utf8');
                this.callbacks.onMessage?.(client, text);
                this.emit('message', client, text);
              } else {
                this.callbacks.onBinary?.(client, fullPayload);
                this.emit('binary', client, fullPayload);
              }
            }
            break;
          }
          default: {
            failAndClose(
              1002,
              `Unsupported WebSocket opcode: 0x${frame.opcode.toString(16)}`,
            );
            return;
          }
        }
      }

      if (decoded.error && !closedEmitted) {
        failAndClose(decoded.error.code, decoded.error.reason);
      }
    };

    socket.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      processChunk(buf);
    });

    socket.on('error', (err: Error) => {
      this.dispatchError(err, client);
      emitCloseOnce(closeCode, closeReason || err.message);
    });

    socket.on('close', () => {
      emitCloseOnce(closeCode, closeReason);
    });

    socket.on('end', () => {
      emitCloseOnce(closeCode, closeReason);
    });

    if (initialHead.length > 0) {
      processChunk(initialHead);
    }
  }

  private dispatchError(error: Error, client?: WsClient): void {
    this.callbacks.onError?.(error, client);
    if (this.listenerCount('error') > 0) {
      this.emit('error', error, client);
    }
  }
}
