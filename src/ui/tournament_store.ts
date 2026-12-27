/**
 * Abstraction for minting, resolving, and tracking Tournament mode (`m=t`)
 * links and attempts.
 *
 * `LocalTournamentStore` provides pure client-side obfuscation (masked `t1.`
 * tokens wrapping `boardId` + optional `viewState`, plus a hashed localStorage
 * guard against peeking in Board Builder before finishing). Because the browser
 * holds mine locations in memory, this is strictly casual anti-tamper — not
 * cryptographic security. A future server-backed `RemoteTournamentStore` can
 * implement this same interface and be swapped in at `initUi()` with minimal
 * changes to the rest of the UI.
 */

export const TOURNAMENT_TOKEN_PREFIX = 't1.';

const TOKEN_MAGIC = 0x54; // 'T'
const TOKEN_VERSION = 0x01;
const TOKEN_CHECKSUM_BYTES = 4;
const TOKEN_KEY_SEED = 'minesweeper-tournament-mode-v1';
const ATTEMPTS_STORAGE_KEY = 'tournamentAttempts';
const LOCKED_BOARDS_STORAGE_KEY = 'tournamentLockedBoards';
const MAX_STORED_ENTRIES = 100;

const BASE64_URL_DIGITS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64_URL_REVERSE = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_URL_DIGITS.length; i++) {
  BASE64_URL_REVERSE[BASE64_URL_DIGITS.charCodeAt(i)] = i;
}

export interface TournamentPayload {
  boardId: string;
  viewState?: string;
}

export interface TournamentFinishResult {
  outcome: 'WON' | 'LOST';
  viewState: string;
  timing?: string;
}

export interface TournamentStore {
  /** Creates an opaque token (or server ID) encapsulating `payload`. */
  create(payload: TournamentPayload): Promise<string>;
  /**
   * Resolves a token (or legacy raw boardId) back into its payload, or `null`
   * if invalid/tampered.
   */
  resolve(token: string): Promise<TournamentPayload | null>;
  /** Returns the recorded attempt count for `attemptKey` without incrementing. */
  getAttemptCount(attemptKey: string): Promise<number>;
  /**
   * Increments the attempt count for `attemptKey` and marks `boardId` locked
   * against Builder peeking.
   */
  recordAttempt(attemptKey: string, boardId: string): Promise<number>;
  /**
   * Finalizes a completed Tournament attempt, unlocking `boardId` for Board
   * Builder inspection.
   */
  finish(
    token: string | undefined,
    payload: TournamentPayload,
    result: TournamentFinishResult,
  ): Promise<TournamentPayload>;
  /**
   * Returns true when `boardId` has an unfinished local Tournament attempt and
   * should not open in Builder.
   */
  isBoardLockedForBuilder(boardId: string): boolean;
}

/** Minimal Storage subset so unit tests can inject an in-memory fake. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Returns true when `value` carries the `t1.` masked Tournament token prefix. */
export function isTournamentToken(
  value: string | null | undefined,
): value is string {
  return !!value && value.startsWith(TOURNAMENT_TOKEN_PREFIX);
}

/**
 * Computes a deterministic 64-bit FNV-1a hex digest (no `crypto.subtle`
 * required).
 */
export function hashTournamentKey(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  );
}

function fnv1a32(bytes: Uint8Array, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function deriveKeystreamState(seed: string): number {
  let s = 0x6d2b79f5;
  for (let i = 0; i < seed.length; i++) {
    s ^= seed.charCodeAt(i);
    s = Math.imul(s, 0x27d4eb2d);
    s ^= s >>> 15;
  }
  return s >>> 0 || 0x13579bdf;
}

function xorWithKeystream(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let state = deriveKeystreamState(TOKEN_KEY_SEED);
  for (let i = 0; i < bytes.length; i++) {
    // SplitMix32 step per byte for a uniform deterministic mask.
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    z = (z ^ (z >>> 16)) >>> 0;
    out[i] = bytes[i] ^ (z & 0xff);
  }
  return out;
}

function writeVarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function readVarint(
  bytes: Uint8Array,
  offset: number,
): {value: number; nextOffset: number} | null {
  let value = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length && shift <= 28) {
    const b = bytes[pos++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return {value: value >>> 0, nextOffset: pos};
    }
    shift += 7;
  }
  return null;
}

function encodeBase64UrlBytes(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out.push(BASE64_URL_DIGITS[b0 >>> 2]);
    out.push(BASE64_URL_DIGITS[((b0 & 0x03) << 4) | (b1 >>> 4)]);
    if (i + 1 < bytes.length) {
      out.push(BASE64_URL_DIGITS[((b1 & 0x0f) << 2) | (b2 >>> 6)]);
    }
    if (i + 2 < bytes.length) {
      out.push(BASE64_URL_DIGITS[b2 & 0x3f]);
    }
  }
  return out.join('');
}

function decodeBase64UrlBytes(input: string): Uint8Array | null {
  if (input.length === 0 || input.length % 4 === 1) return null;
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 4) {
    const c0 = input.charCodeAt(i);
    const c1 = input.charCodeAt(i + 1);
    const c2 = i + 2 < input.length ? input.charCodeAt(i + 2) : -1;
    const c3 = i + 3 < input.length ? input.charCodeAt(i + 3) : -1;
    if (c0 >= 128 || c1 >= 128) return null;
    const v0 = BASE64_URL_REVERSE[c0];
    const v1 = BASE64_URL_REVERSE[c1];
    if (v0 < 0 || v1 < 0) return null;
    let v2 = 0;
    if (c2 >= 0) {
      if (c2 >= 128) return null;
      v2 = BASE64_URL_REVERSE[c2];
      if (v2 < 0) return null;
    }
    let v3 = 0;
    if (c3 >= 0) {
      if (c3 >= 128) return null;
      v3 = BASE64_URL_REVERSE[c3];
      if (v3 < 0) return null;
    }
    out.push(((v0 << 2) | (v1 >>> 4)) & 0xff);
    if (c2 >= 0) {
      out.push((((v1 & 0x0f) << 4) | (v2 >>> 2)) & 0xff);
      if (c3 < 0 && (v2 & 0x03) !== 0) return null;
    } else if ((v1 & 0x0f) !== 0) {
      return null;
    }
    if (c3 >= 0) {
      out.push((((v2 & 0x03) << 6) | v3) & 0xff);
    }
  }
  return new Uint8Array(out);
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {fatal: true});

/** Synchronously encodes a Tournament payload into a masked `t1.` token. */
export function encodeTournamentToken(payload: TournamentPayload): string {
  const boardBytes = utf8Encoder.encode(payload.boardId);
  const stateBytes = payload.viewState
    ? utf8Encoder.encode(payload.viewState)
    : new Uint8Array(0);
  const raw: number[] = [TOKEN_MAGIC, TOKEN_VERSION];
  writeVarint(raw, boardBytes.length);
  for (let i = 0; i < boardBytes.length; i++) raw.push(boardBytes[i]);
  writeVarint(raw, stateBytes.length);
  for (let i = 0; i < stateBytes.length; i++) raw.push(stateBytes[i]);
  const plaintext = new Uint8Array(raw);
  const tag = fnv1a32(plaintext, 0x9e3779b1);
  const envelope = new Uint8Array(plaintext.length + TOKEN_CHECKSUM_BYTES);
  envelope.set(plaintext, 0);
  envelope[plaintext.length] = (tag >>> 24) & 0xff;
  envelope[plaintext.length + 1] = (tag >>> 16) & 0xff;
  envelope[plaintext.length + 2] = (tag >>> 8) & 0xff;
  envelope[plaintext.length + 3] = tag & 0xff;
  return (
    TOURNAMENT_TOKEN_PREFIX + encodeBase64UrlBytes(xorWithKeystream(envelope))
  );
}

/**
 * Synchronously decodes and verifies a `t1.` masked Tournament token. Returns
 * `null` if the prefix, base64, checksum, magic/version, or lengths are
 * invalid.
 */
export function decodeTournamentToken(token: string): TournamentPayload | null {
  if (!isTournamentToken(token)) return null;
  const masked = decodeBase64UrlBytes(
    token.slice(TOURNAMENT_TOKEN_PREFIX.length),
  );
  if (!masked || masked.length < 4 + TOKEN_CHECKSUM_BYTES) return null;
  const envelope = xorWithKeystream(masked);
  const payloadLen = envelope.length - TOKEN_CHECKSUM_BYTES;
  const plaintext = envelope.subarray(0, payloadLen);
  const storedTag =
    ((envelope[payloadLen] << 24) |
      (envelope[payloadLen + 1] << 16) |
      (envelope[payloadLen + 2] << 8) |
      envelope[payloadLen + 3]) >>>
    0;
  if (fnv1a32(plaintext, 0x9e3779b1) !== storedTag) return null;
  if (plaintext[0] !== TOKEN_MAGIC || plaintext[1] !== TOKEN_VERSION) {
    return null;
  }
  const boardLen = readVarint(plaintext, 2);
  if (!boardLen || boardLen.value === 0) return null;
  const boardEnd = boardLen.nextOffset + boardLen.value;
  if (boardEnd >= plaintext.length) return null;
  const stateLen = readVarint(plaintext, boardEnd);
  if (!stateLen) return null;
  const stateEnd = stateLen.nextOffset + stateLen.value;
  if (stateEnd !== plaintext.length) return null;
  try {
    const boardId = utf8Decoder.decode(
      plaintext.subarray(boardLen.nextOffset, boardEnd),
    );
    const viewState =
      stateLen.value > 0
        ? utf8Decoder.decode(plaintext.subarray(stateLen.nextOffset, stateEnd))
        : undefined;
    return {boardId, viewState};
  } catch {
    return null;
  }
}

/**
 * Client-side `TournamentStore` backed by masked `t1.` tokens and
 * `localStorage` (with hashed keys so raw `boardId`s are not stored directly).
 */
export class LocalTournamentStore implements TournamentStore {
  constructor(private readonly storage?: KeyValueStorage) {}

  async create(payload: TournamentPayload): Promise<string> {
    return encodeTournamentToken(payload);
  }

  async resolve(token: string): Promise<TournamentPayload | null> {
    if (isTournamentToken(token)) {
      return decodeTournamentToken(token);
    }
    // Accept legacy/completed unmasked boardId tokens.
    return token ? {boardId: token} : null;
  }

  async getAttemptCount(attemptKey: string): Promise<number> {
    const map = this.readAttempts();
    return map[hashTournamentKey(attemptKey)] ?? 0;
  }

  async recordAttempt(attemptKey: string, boardId: string): Promise<number> {
    const hashedAttempt = hashTournamentKey(attemptKey);
    const map = this.readAttempts();
    const next = (map[hashedAttempt] ?? 0) + 1;
    delete map[hashedAttempt];
    map[hashedAttempt] = next;
    const keys = Object.keys(map);
    while (keys.length > MAX_STORED_ENTRIES) {
      delete map[keys.shift()!];
    }
    this.writeJson(ATTEMPTS_STORAGE_KEY, map);

    const locked = this.readLockedBoards();
    const boardHash = hashTournamentKey(boardId);
    const existingIdx = locked.indexOf(boardHash);
    if (existingIdx >= 0) {
      locked.splice(existingIdx, 1);
    }
    locked.push(boardHash);
    while (locked.length > MAX_STORED_ENTRIES) {
      locked.shift();
    }
    this.writeJson(LOCKED_BOARDS_STORAGE_KEY, locked);
    return next;
  }

  async finish(
    _token: string | undefined,
    payload: TournamentPayload,
    result: TournamentFinishResult,
  ): Promise<TournamentPayload> {
    const locked = this.readLockedBoards();
    const boardHash = hashTournamentKey(payload.boardId);
    const idx = locked.indexOf(boardHash);
    if (idx >= 0) {
      locked.splice(idx, 1);
      this.writeJson(LOCKED_BOARDS_STORAGE_KEY, locked);
    }
    return {boardId: payload.boardId, viewState: result.viewState};
  }

  isBoardLockedForBuilder(boardId: string): boolean {
    if (!boardId || isTournamentToken(boardId)) return false;
    const locked = this.readLockedBoards();
    return locked.includes(hashTournamentKey(boardId));
  }

  private readAttempts(): Record<string, number> {
    try {
      const raw = this.storage?.getItem(ATTEMPTS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, number>;
      }
    } catch {
      // Ignore storage errors.
    }
    return {};
  }

  private readLockedBoards(): string[] {
    try {
      const raw = this.storage?.getItem(LOCKED_BOARDS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string');
      }
    } catch {
      // Ignore storage errors.
    }
    return [];
  }

  private writeJson(key: string, value: unknown): void {
    try {
      this.storage?.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage errors.
    }
  }
}
