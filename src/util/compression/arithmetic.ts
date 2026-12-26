import {
  Bit,
  BitSet,
  BitSetWriter,
  BitReader,
  BitWriter,
  biterator,
} from '../io.js';
import {assert} from '../assert.js';

/**
 * A pair of factory methods for creating ArithmeticEncoder and
 * ArithmeticDecoder instances.
 */
export class Arithmetic {
  /** Create an ArithmeticEncoder. */
  static encoder(output: BitWriter): ArithmeticEncoder {
    return new Float40Encoder(output);
  }

  static decoder(encoded: BitReader): ArithmeticDecoder {
    return new Float40Decoder(encoded);
  }
}

/**
 * A writer for Arithmetic encoding. Each bit written is paired with a
 * probability and encoded to an underlying writer.
 */
export interface ArithmeticEncoder {
  /**
   * Write a single bit, with an associated probability.
   *
   * @throws If this encoder is closed
   */
  encodeBit(p: number, b: Bit): void;

  /**
   * Close this Arithmetic Writer. Note: This does _not_ close the underlying
   * writer. It flushes any pending bits, and writes enough information to the
   * stream to ensure the decoder can restore the original stream.
   */
  close(): void;

  /** Returns true if this encoder is closed. */
  isClosed(): boolean;

  /**
   * Create a clone of this encoder, saving its state. This allows for a partial
   * encoding to be saved, and then multiple endings to be created from that
   * state.
   */
  clone(writer: BitWriter): ArithmeticEncoder;
}

/**
 * A reader for Arithmetic decoding. Each bit read is preceded by a probability
 * allowing the decoded bits to be generated.
 */
export interface ArithmeticDecoder {
  /**
   * Read a decoded bit from the reader. Note, it is possible for this decoder
   * to return isClosed() => false, but then throw an error on the next call to
   * decodeBit. The issue is that it's impossible to know if the end of the
   * stream has been reached until the next probability value is provided. As
   * such, clients must maintain some external means of detecting the end of the
   * stream to prevent this error.
   *
   * @param p The probability that the next bit will be a zero. Must match
   *   exactly the probability used when the stream was encoded.
   * @returns The next bit
   * @throws If this decoder is closed, or if there are no more bits in the
   *   encoded stream.
   */
  decodeBit(p: number): Bit;

  /**
   * Close this Arithmetic Reader. Note: This does _not_ close the underlying
   * reader.
   */
  close(): void;

  /** Returns true if this decoder is closed. */
  isClosed(): boolean;
}

/**
 * A generic coder that encodes/decodes from a reader/decoder to an
 * encoder/writer.
 */
export interface ArithmeticCoder {
  /** Encode from a reader */
  encode(input: BitReader, encoder: ArithmeticEncoder): void;
  /** Decode to a writer */
  decode(decoder: ArithmeticDecoder, output: BitWriter): void;
}

/** A generic coder thet encodes/decodes a value */
export interface ArithmeticValueCoder<V> {
  /** Encode a value */
  encodeValue(value: V, encoder: ArithmeticEncoder): void;
  /** Decode a value */
  decodeValue(decoder: ArithmeticDecoder): V;
}

/** A pairing of a bit pattern with a probability */
export interface ArithmeticSymbol {
  value: BitSet;
  weight: number;
}

/** A Coder that uses distinct bit patterns and mutable weights as the values */
export class ArithmeticModel
  implements ArithmeticValueCoder<BitSet>, ArithmeticCoder
{
  private readonly root: ModelNode;

  constructor(symbols: ArithmeticSymbol[]) {
    this.root = generateModelTree(symbols);
  }

  /** Encode a single symbol from input */
  encode(input: BitReader, encoder: ArithmeticEncoder): void {
    let node: ModelNode = this.root;
    for (;;) {
      const bit = input.read();
      const w0 = node.weights[0];
      const w1 = node.weights[1];
      const total = w0 + w1;
      assert(total > 0, 'Cannot encode with zero-weight model');
      if (w0 > 0 && w1 > 0) {
        encoder.encodeBit(w0 / total, bit);
      } else {
        assert(node.weights[bit] > 0, 'Cannot encode zero-weight symbol');
      }
      const child = node.children[bit];
      if (!child || child.isLeaf) {
        return;
      }
      node = child;
    }
  }

  encodeValue(value: BitSet, encoder: ArithmeticEncoder): void {
    const reader = value.toReader();
    this.encode(reader, encoder);
    assert(reader.isClosed(), 'value contains data past the symbol');
  }

  decode(decoder: ArithmeticDecoder, output: BitWriter): void {
    let node: ModelNode = this.root;
    for (;;) {
      const w0 = node.weights[0];
      const w1 = node.weights[1];
      const total = w0 + w1;
      assert(total > 0, 'Cannot decode with zero-weight model');
      const bit: Bit =
        w0 === 0 ? 1 : w1 === 0 ? 0 : decoder.decodeBit(w0 / total);
      output.write(bit);
      const child = node.children[bit];
      if (!child || child.isLeaf) {
        return;
      }
      node = child;
    }
  }

  decodeValue(decoder: ArithmeticDecoder): BitSet {
    const output = new BitSetWriter();
    this.decode(decoder, output);
    return output.bitset;
  }

  /**
   * Adjusts the weight of `value` by `delta` in O(bit-length) without
   * rebuilding the tree.
   */
  updateWeight(value: BitSet, delta: number): void {
    const {leaf, path} = this.findLeaf(value);
    const next = leaf.leafWeight + delta;
    assert(next >= 0, 'Symbol weight must not be negative');
    this.applyLeafWeight(leaf, path, next);
  }

  /**
   * Sets the weight of `value` to an exact non-negative value in O(bit-length)
   * without rebuilding the tree.
   */
  setWeight(value: BitSet, weight: number): void {
    assert(weight >= 0, 'Symbol weight must not be negative');
    const {leaf, path} = this.findLeaf(value);
    this.applyLeafWeight(leaf, path, weight);
  }

  private findLeaf(value: BitSet): {
    leaf: ModelNode;
    path: Array<{node: ModelNode; bit: Bit}>;
  } {
    assert(value.length > 0, 'Empty value');
    const path: Array<{node: ModelNode; bit: Bit}> = [];
    let node: ModelNode = this.root;
    for (let i = 0; i < value.length; i++) {
      const bit = value.getBit(i);
      const child = node.children[bit];
      assert(child !== undefined, 'Unknown symbol in ArithmeticModel');
      path.push({node, bit});
      node = child!;
    }
    assert(node.isLeaf, 'Value is a prefix, not a complete symbol');
    return {leaf: node, path};
  }

  private applyLeafWeight(
    leaf: ModelNode,
    path: Array<{node: ModelNode; bit: Bit}>,
    weight: number,
  ): void {
    leaf.leafWeight = weight;
    // Recompute parent weights bottom-up to avoid floating-point drift.
    let childWeight = weight;
    for (let i = path.length - 1; i >= 0; i--) {
      const {node, bit} = path[i];
      node.weights[bit] = childWeight;
      childWeight = node.weights[0] + node.weights[1];
    }
  }
}

/**
 * Convenience function to encode a decoded stream to a provided writer. This
 * prevents a caller from having to manage creation and closing of the
 * ArithmeticEncoder.
 *
 * @param input
 */
export function encodeToWriter(
  input: BitReader,
  coder: ArithmeticCoder,
  writer: BitWriter,
  options?: {count?: number},
): void {
  const count = options?.count ?? 1;
  const encoder = Arithmetic.encoder(writer);
  for (let i = 0; i < count; i++) {
    coder.encode(input, encoder);
  }
  encoder.close();
}

/** Convenience function to encode an input to a bitset. */
export function encodeToBitSet(
  input: BitReader,
  coder: ArithmeticCoder,
  output?: BitSetWriter,
  count?: number,
): BitSet;
export function encodeToBitSet(
  input: BitReader,
  coder: ArithmeticCoder,
  count: number,
): BitSet;
export function encodeToBitSet(
  input: BitReader,
  coder: ArithmeticCoder,
  outputOrCount?: BitSetWriter | number,
  count?: number,
): BitSet {
  let writer: BitSetWriter;
  if (typeof outputOrCount === 'number') {
    count = outputOrCount;
    writer = new BitSetWriter();
  } else {
    writer = outputOrCount ?? new BitSetWriter();
    count = count ?? 1;
  }

  encodeToWriter(input, coder, writer, {count});
  return writer.bitset;
}

/** Convenience function to encode a value to a Writer */
export function encodeValuesToWriter<V>(
  value: V[],
  coder: ArithmeticValueCoder<V>,
  writer: BitWriter,
): void {
  const encoder = Arithmetic.encoder(writer);
  for (const val of value) {
    coder.encodeValue(val, encoder);
  }
  encoder.close();
}
export function encodeValueToWriter<V>(
  value: V,
  coder: ArithmeticValueCoder<V>,
  writer: BitWriter,
): void {
  return encodeValuesToWriter([value], coder, writer);
}

/** Convenience function to encode a value to a BitSet */
export function encodeValuesToBitSet<V>(
  value: V[],
  coder: ArithmeticValueCoder<V>,
  output?: BitSetWriter,
): BitSet {
  const bitset = output ? output.bitset : new BitSet();
  const writer = output ?? bitset.toWriter();
  encodeValuesToWriter(value, coder, writer);
  return bitset;
}
export function encodeValueToBitSet<V>(
  value: V,
  coder: ArithmeticValueCoder<V>,
  output?: BitSetWriter,
): BitSet {
  return encodeValuesToBitSet([value], coder, output);
}

/**
 * Convenience function to decode an encoded stream to a provided writer. This
 * prevents a caller from having to manage creation and closing of the
 * ArithmeticDecoder
 */
export function decodeToWriter(
  encoded: BitReader,
  coder: ArithmeticCoder,
  writer: BitWriter,
  options?: {count?: number},
): void {
  const count = options?.count ?? 1;
  const decoder = Arithmetic.decoder(encoded);
  for (let i = 0; i < count; i++) {
    coder.decode(decoder, writer);
  }
  decoder.close();
}

/** Convenience function to decode an encoded stream to a bitset. */
export function decodeToBitSet(
  encoded: BitReader,
  coder: ArithmeticCoder,
  output?: BitSetWriter,
  count?: number,
): BitSet;
export function decodeToBitSet(
  encoded: BitReader,
  coder: ArithmeticCoder,
  count: number,
): BitSet;
export function decodeToBitSet(
  encoded: BitReader,
  coder: ArithmeticCoder,
  outputOrCount?: BitSetWriter | number,
  count?: number,
): BitSet {
  let writer: BitSetWriter;
  if (typeof outputOrCount === 'number') {
    count = outputOrCount;
    writer = new BitSetWriter();
  } else {
    writer = outputOrCount ?? new BitSetWriter();
    count = count ?? 1;
  }
  decodeToWriter(encoded, coder, writer, {count});
  return writer.bitset;
}

/** Convenience function to decode an encoded value */
export function decodeValue<V>(
  encoded: BitReader,
  coder: ArithmeticValueCoder<V>,
): V {
  const decoder = Arithmetic.decoder(encoded);
  const value = coder.decodeValue(decoder);
  decoder.close();
  return value;
}

export function decodeValues<V>(
  encoded: BitReader,
  coder: ArithmeticValueCoder<V>,
  count: number,
): V[] {
  const result: V[] = [];
  const decoder = Arithmetic.decoder(encoded);
  for (let i = 0; i < count; i++) {
    result.push(coder.decodeValue(decoder));
  }
  decoder.close();
  return result;
}

/**
 * Encode and decode streams using a fixed probability, and an optional
 * bit-count
 */
export class FixedProbabilityArithmeticCoder implements ArithmeticCoder {
  constructor(
    private readonly p: number,
    private readonly bitCount = -1,
  ) {
    assert(p >= 0 && p <= 1, 'Probability must be between zero and one');
  }

  encode(input: BitReader, encoder: ArithmeticEncoder): void {
    encoder = boundedEncoder(encoder, this.bitCount);
    if (encoder.isClosed()) return;

    for (const bit of biterator(input)) {
      encoder.encodeBit(this.p, bit);
      if (encoder.isClosed()) return;
    }
  }

  decode(decoder: ArithmeticDecoder, output: BitWriter): void {
    decoder = boundedDecoder(decoder, this.bitCount);

    while (!decoder.isClosed()) {
      output.write(decoder.decodeBit(this.p));
    }
  }
}

/**
 * An arithmetic model for cases where there is a known number of zeros, out of
 * a known total.
 */
export class CountCoder implements ArithmeticCoder {
  /**
   * @param n The total number of items to choose from
   * @param z The total number of zeros
   */
  constructor(
    private readonly n: number,
    private readonly z: number,
  ) {
    assert(n >= 0);
    assert(z >= 0 && z <= n);
    assert(
      Math.trunc(n) === n && Math.trunc(z) === z,
      'n and z must be integers',
    );
  }

  encode(input: BitReader, encoder: ArithmeticEncoder): void {
    let n = this.n;
    let z = this.z;

    for (const bit of biterator(input)) {
      encoder.encodeBit(z / n, bit);
      if (!--n) {
        return;
      }
      if (!bit) --z;
    }
  }
  decode(decoder: ArithmeticDecoder, writer: BitWriter): void {
    let n = this.n;
    let z = this.z;

    for (; n; --n) {
      const bit = decoder.decodeBit(z / n);
      writer.write(bit);
      if (!bit) --z;
    }
  }
}

/** A Coder that encodes a value evenly distributed between a max and min */
export class NumberCoder implements ArithmeticValueCoder<number> {
  private readonly max: number;
  private readonly mask: number;

  constructor(
    max: number,
    private readonly min = 0,
  ) {
    assert(max > min);
    // normalize max to be relative to min, and inclusive
    this.max = (max - min - 1) >>> 0;
    this.mask = max ? 1 << (31 - Math.clz32(this.max)) : 0;
  }

  encodeValue(value: number, encoder: ArithmeticEncoder): void {
    let mask = this.mask;
    let lowOrderState = false;
    value -= this.min;
    assert(value >= 0 && value <= this.max);
    while (mask) {
      // The p calculation goes like:
      // numZeros = mask; // mask is a single binary digit
      // numOnes =
      //   (this.max & mask) ?    // i.e if the `mask` digit is set in mask
      //     (max & (mask-1)) + 1 :  // all digits below `mask`, plus one
      //     0;  // If the `max` digit is zero, any '1' would be out of range
      //
      // ex: max = 0b1010; // inclusive
      //     val = 0b1001;
      // First bit:
      //       b = 0b1000
      // numZeros = 0b1000
      // numOnes = 0b0010 + 0b0001
      //       p = numZeros / (numZeros + numOnes)
      // Second bit:
      //       b = 0b0100
      // numZeros = 0b0100
      // numOnes = 0
      //       p = 1
      // Third bit:
      //       b = 0b0010
      // numZeros = 0b0010
      // numOnes = 0b0000 + 0b0001
      //       p = numZeros / (numZeros + numOnes)
      //
      // At this point, val's bit is '0', and max's bit is '1', so we enter the
      // state where all remaining bits get p = 0.5
      const p = lowOrderState
        ? 0.5
        : mask / (mask + (this.max & mask ? (this.max & (mask - 1)) + 1 : 0));
      const bit = value & mask ? 1 : 0;
      encoder.encodeBit(p, bit);

      lowOrderState ||= !bit && !!(this.max & mask);
      mask >>>= 1;
    }
  }
  decodeValue(decoder: ArithmeticDecoder): number {
    let mask = this.mask;
    let lowOrderState = false;
    let value = 0;
    while (mask) {
      const p = lowOrderState
        ? 0.5
        : mask / (mask + (this.max & mask ? (this.max & (mask - 1)) + 1 : 0));
      const bit = decoder.decodeBit(p);
      value |= bit * mask;

      lowOrderState ||= !bit && !!(this.max & mask);
      mask >>>= 1;
    }
    return value + this.min;
  }
}

export class BitExtendedCoder
  implements ArithmeticCoder, ArithmeticValueCoder<number>
{
  private readonly p: number;

  /**
   * @param payloadBits The number of bits in the initial payload
   * @param p The probability that any extended bits will be needed. Ex, for a
   *   payload of 3, the first four bits hava a 0.5 probability. If that last
   *   bit was a '1', then the immediately following bit has a `p` chance of
   *   being a '0'. Similarly (if continued) the next bit is a 50/50, but the
   *   one following has `p` chance of being a '0'. And so on.
   */
  constructor(
    private readonly payloadBits: number,
    p = 0.5,
  ) {
    this.p = 1 - p;
  }

  encode(input: BitReader, encoder: ArithmeticEncoder): void {
    if (this.payloadBits) {
      for (let i = 0; i < this.payloadBits; ++i) {
        encoder.encodeBit(0.5, input.isClosed() ? 0 : input.read());
      }
      if (input.isClosed()) {
        encoder.encodeBit(0.5, 0);
        return;
      }
      encoder.encodeBit(0.5, 1);
    }
    for (;;) {
      const nextBit = input.isClosed() ? 0 : input.read();
      if (input.isClosed()) {
        encoder.encodeBit(this.p, 0);
        return;
      }
      encoder.encodeBit(this.p, 1);
      encoder.encodeBit(0.5, nextBit);
    }
  }

  encodeValue(value: number, encoder: ArithmeticEncoder): void {
    this.encode(
      new BitSetWriter().writeBatch(value).bitset.trim().toReader(),
      encoder,
    );
  }

  encodeBigInt(value: bigint, encoder: ArithmeticEncoder): void {
    this.encode(
      new BitSetWriter().writeBigBits(value).bitset.trim().toReader(),
      encoder,
    );
  }

  decode(decoder: ArithmeticDecoder, output: BitWriter): void {
    if (this.payloadBits) {
      for (let i = 0; i < this.payloadBits; ++i) {
        output.write(decoder.decodeBit(0.5));
      }
      const continueBit = decoder.decodeBit(0.5);
      if (!continueBit) {
        return;
      }
    }
    for (;;) {
      const endBit = decoder.decodeBit(this.p);
      if (!endBit) {
        output.write(1);
        return;
      }
      output.write(decoder.decodeBit(0.5));
    }
  }

  decodeValue(decoder: ArithmeticDecoder): number {
    const output = new BitSet();
    this.decode(decoder, output.toWriter());
    assert(
      output.trim().length <= 32,
      'Value too large for a number. Use decodeBigInt',
    );
    return output.getBits(0);
  }

  decodeBigInt(decoder: ArithmeticDecoder): bigint {
    const output = new BitSet();
    this.decode(decoder, output.toWriter());
    return output.toBigInt();
  }

  asBigintCoder(): ArithmeticCoder & ArithmeticValueCoder<bigint> {
    return {
      encode: (input, encoder) => {
        this.encode(input, encoder);
      },
      decode: (decoder, output) => {
        this.decode(decoder, output);
      },
      encodeValue: (value, encoder) => this.encodeBigInt(value, encoder),
      decodeValue: decoder => this.decodeBigInt(decoder),
    };
  }
}

/**
 * Create a view on an ArithmeticEncoder that is limited in the number of bits
 * it can encode.
 */
function boundedEncoder(
  encoder: ArithmeticEncoder,
  bitCount?: number,
): ArithmeticEncoder {
  if (bitCount === undefined || bitCount < 0) {
    // no bounds - just use the existing encoder
    return encoder;
  }
  return {
    encodeBit(p: number, b: Bit) {
      assert(bitCount! > 0, 'Stream has ended');
      encoder.encodeBit(p, b);
      bitCount!--;
    },
    close() {
      encoder.close();
    },
    isClosed() {
      return bitCount! <= 0 || encoder.isClosed();
    },
    clone() {
      throw new Error('Not Implemented');
    },
  };
}

/**
 * Create a view on an ArithmeticDecoder that is limited in the number of bits
 * it can decode.
 */
function boundedDecoder(
  decoder: ArithmeticDecoder,
  bitCount?: number,
): ArithmeticDecoder {
  if (bitCount === undefined || bitCount < 0) {
    // no bounds - just use the existing encoder
    return decoder;
  }
  return {
    decodeBit(p: number): Bit {
      assert(bitCount! > 0, 'Stream has ended');
      bitCount!--;
      return decoder.decodeBit(p);
    },
    close() {
      decoder.close();
    },
    isClosed() {
      return bitCount! <= 0 || decoder.isClosed();
    },
  };
}

/** A node in the Arithmetic Model */
interface ModelNode {
  isLeaf: boolean;
  leafWeight: number;
  weights: [number, number];
  children: [ModelNode?, ModelNode?];
}

/** Helper function for creating an ArithmeticModel */
function generateModelTree(symbols: ArithmeticSymbol[]): ModelNode {
  assert(symbols.length, 'Need at least one item to construct the Model');

  function indexItem(item: ArithmeticSymbol, root: ModelNode): void {
    assert(item.value.length, 'Empty value');
    assert(item.weight >= 0, 'Weights must not be negative');
    let node: ModelNode = root;
    for (let i = 0; i < item.value.length; i++) {
      const bit = item.value.getBit(i);
      node.weights[bit] += item.weight;
      const child = (node.children[bit] = node.children[bit] ?? {
        isLeaf: false,
        leafWeight: 0,
        weights: [0, 0],
        children: [undefined, undefined],
      });
      assert(
        !child.isLeaf,
        'Common prefix: ' +
          item.value.getBigBits(0, i) +
          ' is a prefix for ' +
          item.value.toBigInt(),
      );
      node = child;
    }
    assert(
      !node.children[0] && !node.children[1],
      'Indexing item is a prefix of one or more other items: ' +
        item.value.toBigInt(),
    );
    node.isLeaf = true;
    node.leafWeight = item.weight;
  }

  const root: ModelNode = {
    isLeaf: false,
    leafWeight: 0,
    weights: [0, 0],
    children: [undefined, undefined],
  };

  for (const item of symbols) {
    indexItem(item, root);
  }

  return root;
}

const TWO_8 = 2 ** 8; // 2^8
const TWO_32 = 2 ** 32; // 2^32
const TWO_40 = 2 ** 40; // 2^40
const MAX_40 = TWO_40 - 1; // 2^40 - 1 (0xffffffffff)
const INV_2_32 = 1 / TWO_32; // 1 / 2^32 (shifts right 32 bits)

const REV8 = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let b = i;
  let r = 0;
  for (let j = 0; j < 8; j++) {
    r = (r << 1) | (b & 1);
    b >>>= 1;
  }
  REV8[i] = r;
}

/**
 * Arithmetic encoder operating over a 40-bit integer range (`0 .. 2^40 - 1`)
 * stored in standard IEEE-754 JavaScript `number`s.
 *
 * Strategy:
 *
 * - **Why 40 bits / 8-bit cadence in JS:** Using a single `number` below
 *   `Number.MAX_SAFE_INTEGER` (2^53 - 1) lets interval splitting (`Math.trunc`)
 *   and comparison run in native floating-point/integer ops without `BigInt` or
 *   multi-word emulation. Whenever the top 8 bits (`Math.floor(x * INV_2_32)`)
 *   of `low` and `high` match, `x >>> 0` strips those 8 bits in a single
 *   bitwise op and `* TWO_8` shifts the lower 32 bits back into the 40-bit
 *   window.
 * - **Straddling:** If `low` and `high` straddle a `2^32` boundary, the window
 *   can temporarily narrow below 32 bits; however, `low === high` guarantees
 *   matching top 8 bits and immediately renormalizes back to 8 bits, so
 *   interval inversion cannot occur and compression loss is negligible.
 * - **Endianness (`REV8`):** `BitWriter` batches are LSB-first while arithmetic
 *   coding is MSB-first. Reversing each emitted byte via `REV8` keeps the
 *   output stream uniformly MSB-first in one table lookup per 8 encoded bits.
 * - **End of stream:** Streams are assumed to be self-delimiting (callers know
 *   when to stop decoding) with implicit zero-padding on decode. `close()`
 *   emits the minimal prefix whose zero-padded value lies within `[this.low,
 *   this.high]` (omitting trailing zeros), and leaves `writer` open.
 */
class Float40Encoder implements ArithmeticEncoder {
  private low = 0;
  private high = MAX_40;
  private closed = false;

  constructor(private readonly writer: BitWriter) {}

  /**
   * Encode a single bit. This method will occasionally write 8 encoded bits to
   * `writer`.
   */
  encodeBit(p: number, b: Bit) {
    assert(!this.closed, 'Encoder is closed');
    assert(!(p <= 0 && b === 0), 'Invalid 0-bit with 0% probability');
    assert(!(p >= 1.0 && b !== 0), 'Invalid 1-bit with 100% probability');
    if (p <= 0 || p >= 1.0) {
      return;
    }

    const mid = this.low + Math.trunc((this.high - this.low) * p);

    if (b !== 0) {
      this.low = mid + 1;
    } else {
      this.high = mid;
    }

    let top = Math.floor(this.low * INV_2_32);
    while (top === Math.floor(this.high * INV_2_32)) {
      this.writer.writeBatch(REV8[top], 8);
      this.low = (this.low >>> 0) * TWO_8;
      this.high = (this.high >>> 0) * TWO_8 + 0xff;
      top = Math.floor(this.low * INV_2_32);
    }
  }

  /**
   * Flushes the common leading bits of `low` and `high`. If `low` already has
   * all zeros in the remaining bits, trailing zeros are trimmed; otherwise a
   * `'1'` bit is appended so the zero-padded value falls within `[this.low,
   * this.high]`.
   */
  close() {
    if (this.closed) {
      return;
    }
    this.closed = true;

    const lowTop8 = Math.floor(this.low * INV_2_32);
    const highTop8 = Math.floor(this.high * INV_2_32);
    const bitsMatch = Math.clz32(lowTop8 ^ highTop8) - 24;
    let word = bitsMatch === 0 ? 0 : lowTop8 >>> (8 - bitsMatch);
    let bitCount = bitsMatch;

    const remMask = (1 << (8 - bitsMatch)) - 1;
    if ((lowTop8 & remMask) === 0 && this.low >>> 0 === 0) {
      while (bitCount > 0 && (word & 1) === 0) {
        word >>>= 1;
        bitCount--;
      }
    } else {
      word = (word << 1) | 1;
      bitCount++;
    }

    if (bitCount > 0) {
      this.writer.writeBatch(REV8[word << (8 - bitCount)], bitCount);
    }
  }

  isClosed(): boolean {
    return this.closed;
  }

  clone(writer: BitWriter): ArithmeticEncoder {
    const encoder = new Float40Encoder(writer);
    encoder.low = this.low;
    encoder.high = this.high;
    encoder.closed = this.closed;

    return encoder;
  }
}

/**
 * Arithmetic decoder paired with {@link Float40Encoder}, maintaining a matching
 * 40-bit `[low, high]` window and 40-bit `encoded` lookahead buffer.
 *
 * Strategy:
 *
 * - **Lookahead & renormalization:** Pre-loads 40 bits (5 bytes) on construction
 *   and shifts in 1 byte via `loadEncoded()` whenever the top 8 bits of `low`
 *   and `high` match, mirroring `Float40Encoder`.
 * - **Zero-padding & EOF handling:** Assumes callers stop decoding via their own
 *   framing/count rather than an explicit EOF marker, and treats the stream
 *   past `reader.isClosed()` as an infinite sequence of `0` bits. In
 *   `loadEncoded()`, reading `count < 8` bits at EOF leaves bits `count..7` of
 *   `raw` as `0`; passing `raw` through `REV8[raw]` places the read bits into
 *   the high bits `7..(8 - count)` and automatically zero-pads the low bits.
 */
class Float40Decoder implements ArithmeticDecoder {
  private low = 0;
  private high = MAX_40;

  private encoded = 0;
  private closed = false;

  constructor(private readonly reader: BitReader) {
    // load 40 bits into encoded
    for (let i = 0; i < 5; i++) {
      this.loadEncoded();
    }
  }

  private loadEncoded() {
    let raw = 0;
    let count = 0;
    while (count < 8 && !this.reader.isClosed()) {
      const take = Math.min(8 - count, this.reader.pending());
      raw |= this.reader.readBatch(take) << count;
      count += take;
    }

    this.low = (this.low >>> 0) * TWO_8;
    this.high = (this.high >>> 0) * TWO_8 + 0xff;
    this.encoded = (this.encoded >>> 0) * TWO_8 + REV8[raw];
  }

  decodeBit(p: number): Bit {
    assert(!this.closed, 'Decoder is closed');
    if (p <= 0.0) {
      return 1;
    }
    if (p >= 1.0) {
      return 0;
    }

    const mid = this.low + Math.trunc((this.high - this.low) * p);

    let bit: Bit;
    if (this.encoded <= mid) {
      bit = 0;
      this.high = mid;
    } else {
      bit = 1;
      this.low = mid + 1;
    }

    while (
      Math.floor(this.low * INV_2_32) === Math.floor(this.high * INV_2_32)
    ) {
      this.loadEncoded();
    }

    return bit;
  }

  close() {
    this.closed = true;
  }

  isClosed() {
    return this.closed;
  }
}

/**
 * Encodes an optional value: a single presence bit at probability `pPresent`
 * followed by `inner` only when `value !== undefined`.
 */
export class OptionalCoder<T> implements ArithmeticValueCoder<T | undefined> {
  constructor(
    private readonly inner: ArithmeticValueCoder<T>,
    private readonly pPresent = 0.5,
  ) {}

  encodeValue(value: T | undefined, encoder: ArithmeticEncoder): void {
    const present = value !== undefined;
    encoder.encodeBit(1 - this.pPresent, present ? 1 : 0);
    if (present) {
      this.inner.encodeValue(value, encoder);
    }
  }

  decodeValue(decoder: ArithmeticDecoder): T | undefined {
    return decoder.decodeBit(1 - this.pPresent) === 1
      ? this.inner.decodeValue(decoder)
      : undefined;
  }
}
