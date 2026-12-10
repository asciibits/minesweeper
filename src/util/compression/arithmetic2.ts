export type Bit = 0 | 1;

export interface NextBits {
  readonly bits: number;
  readonly last_bit_count?: number;
}

export interface BitSource {
  read(): NextBits;
}

export interface BitSink {
  write(bits: NextBits): void;
}

export class Arithmetic {
  static encoder(_bit_sink: BitSink) {}

  static decoder(_bit_source: BitSource) {}
}

const MAX = 0xffffffffffffffffn;

function to_64(val: bigint): bigint {
  return BigInt.asUintN(64, val);
}

function calc_mid(high: bigint, low: bigint, p: number): bigint {
  const range = to_64(high - low);
  return to_64(to_64(BigInt(Math.trunc(Number(range) * p))) + low);
}

export class ArithmeticEncoder {
  private high = MAX;
  private low = 0n;

  constructor(private readonly bitSink: BitSink) {}

  encodeBit(p: number, b: Bit): void {
    if (p <= 0.0) {
      if (b === 0) {
        throw new Error('Invald bit set with zero probability.');
      }
      return;
    }
    if (p >= 1.0) {
      if (b !== 0) {
        throw new Error('Invald bit not set with 100% probability.');
      }
      return;
    }

    const mid = calc_mid(this.high, this.low, p);
    if (b === 0) {
      this.low = to_64(mid + 1n);
    } else {
      this.high = mid;
    }

    const high_32 = to_64(this.high >> 32n);
    const low_32 = to_64(this.low >> 32n);
    if (high_32 === low_32) {
      this.bitSink.write({
        bits: Number(high_32),
      });
      this.low = to_64(this.low << 32n);
      this.high = to_64(to_64(this.high << 32n) | 0xffffffffn);
    }
  }

  finish() {
    const high_32 = Number(this.high >> 32n);
    const low_32 = Number(this.low >> 32n);

    const match = high_32 ^ low_32;
    const last_bit_count = Math.clz32(match);

    this.bitSink.write({
      bits: match & ~(-1 >>> last_bit_count),
      last_bit_count,
    });
  }
}

export class ArithmeticDecoder {
  private high = MAX;
  private low = 0n;

  private encoded = 0n;
  private encodedCursor?: number;

  constructor(private readonly bitSource: BitSource) {
    // load in 64 bits of data
    this.loadEncoded();
    this.loadEncoded();
  }

  loadEncoded() {
    if (this.encodedCursor != null) {
      this.encoded = to_64(this.encoded << 32n);
      this.encodedCursor += 32;
    } else {
      const {bits, last_bit_count} = this.bitSource.read();
      this.encoded = to_64(to_64(this.encoded << 32n) | BigInt(bits));
      this.encodedCursor = last_bit_count;
    }
  }

  decodeBit(p: number): Bit {
    if (p <= 0.0) {
      return 0;
    }
    if (p >= 1.0) {
      return 1;
    }

    const mid = calc_mid(this.high, this.low, p);
    let bit: Bit;

    if (this.encoded > mid) {
      this.low = to_64(mid + 1n);
      bit = 0;
    } else {
      this.high = mid;
      bit = 1;
    }

    const high_32 = to_64(this.high >> 32n);
    const low_32 = to_64(this.low >> 32n);
    if (high_32 === low_32) {
      this.low = to_64(this.low << 32n);
      this.high = to_64(to_64(this.high << 32n) | 0xffffffffn);
      this.loadEncoded();
    }

    return bit;
  }

  // atEnd(): bool {
  //   if (this.encodedCursor == undefined) {
  //     return false;
  //   }
  //   if (this.encodedCursor >= 64) {
  //     return true;
  //   }

  // }
}
