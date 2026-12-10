export class NextBits {
  constructor(bits: number);

  /**
   * @param bits The (up to) 32 bits of data.
   * @param last_bit_count If not undefined, this indicates that this is the
   *   last set of bits in the stream, and its value indicates the number of
   *   bits in `bits` that are available.
   */
  constructor(
    public readonly bits: number,
    public readonly last_bit_count?: number,
  ) {}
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

export class ArithmeticEncoder {}
