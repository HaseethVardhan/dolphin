import type { AttachmentApi } from '@/lib/attachments/api';
import type { PictureSource } from '@/lib/attachments/pictures';

/** Enough to look back without loading anything again. */
const MOST = 60;

/** An `img` cannot say who is asking, so each picture is loaded once and then shown from memory. */
export class Pictures {
  /** How many places on the screen show it. */
  private readonly shown = new Map<string, number>();
  private readonly kept = new Map<string, PictureSource>();
  private readonly loading = new Map<string, Promise<PictureSource>>();
  private readonly api: AttachmentApi;

  constructor(api: AttachmentApi, _userId: string) {
    this.api = api;
  }

  keep = (id: string, uri: string): void => {
    this.kept.set(id, { uri });
  };

  /** It cannot be shown from there any more. The server still has it. */
  drop(id: string): void {
    this.kept.delete(id);
  }

  known(id: string): PictureSource | undefined {
    return this.kept.get(id);
  }

  /** Call what it returns when the picture leaves the screen. Then the oldest ones that nobody sees make room. */
  show(id: string): () => void {
    this.shown.set(id, (this.shown.get(id) ?? 0) + 1);
    return () => {
      const count = (this.shown.get(id) ?? 1) - 1;
      if (count > 0) this.shown.set(id, count);
      else this.shown.delete(id);
      for (const [other, { uri }] of this.kept) {
        if (this.kept.size <= MOST) return;
        if (this.shown.has(other)) continue;
        this.kept.delete(other);
        URL.revokeObjectURL(uri);
      }
    };
  }

  async load(id: string): Promise<PictureSource> {
    const known = this.kept.get(id);
    if (known) return known;
    const loading =
      this.loading.get(id) ??
      this.api
        .download(id)
        .then((blob) => {
          const source = { uri: URL.createObjectURL(blob) };
          this.kept.set(id, source);
          return source;
        })
        .finally(() => this.loading.delete(id));
    this.loading.set(id, loading);
    return loading;
  }
}
