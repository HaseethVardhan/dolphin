/** Longer than most breaks of a line, and short enough that what is said in it is still an answer to something. */
const MOST_BYTES = 8 * 32_000;

/** The newest seconds of the microphone, for a line that lost some of them. */
export class RecentSound {
  private pieces: ArrayBuffer[] = [];
  private size = 0;

  add(piece: ArrayBuffer): void {
    this.pieces.push(piece);
    this.size += piece.byteLength;
    while (this.size > MOST_BYTES) this.size -= this.pieces.shift()!.byteLength;
  }

  clear(): void {
    this.pieces = [];
    this.size = 0;
  }

  /** The pieces that hold the last so many bytes, in order. */
  last(bytes: number): ArrayBuffer[] {
    let from = this.pieces.length;
    for (let left = bytes; left > 0 && from > 0; from -= 1) left -= this.pieces[from - 1].byteLength;
    return this.pieces.slice(from);
  }
}
