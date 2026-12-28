import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { type AttachmentApi, createAttachmentApi, isGone } from '@/lib/attachments/api';
import { AttachmentDraft, type DraftState } from '@/lib/attachments/draft';
import { pickedBefore } from '@/lib/attachments/pick';
import { type PictureSource, Pictures } from '@/lib/attachments/pictures';
import { forgetUri, prepareFile } from '@/lib/attachments/prepare';
import { createUuid } from '@/lib/uuid';

interface Attachments {
  api: AttachmentApi;
  draft: AttachmentDraft;
  pictures: Pictures;
}

const AttachmentsContext = createContext<Attachments | null>(null);

function create(api: AttachmentApi, userId: string): Attachments {
  const pictures = new Pictures(api, userId);
  const draft = new AttachmentDraft({
    createId: createUuid,
    prepare: prepareFile,
    upload: api.upload,
    remove: api.remove,
    keep: pictures.keep,
    known: (id) => pictures.known(id)?.uri ?? null,
    forget: forgetUri,
  });
  return { api, draft, pictures };
}

/** Holds the files that wait in the message box, so that they can be dropped on every screen. */
export function AttachmentsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [attachments] = useState(() => create(createAttachmentApi(userId), userId));

  useEffect(() => {
    pickedBefore().then(attachments.draft.add, console.warn);
  }, [attachments]);

  return <AttachmentsContext value={attachments}>{children}</AttachmentsContext>;
}

function useAttachments(): Attachments {
  const attachments = useContext(AttachmentsContext);
  if (!attachments) throw new Error('Files must be used within an AttachmentsProvider.');
  return attachments;
}

export function useDraft(): AttachmentDraft {
  return useAttachments().draft;
}

export function useDraftState(): DraftState {
  const { subscribe, getState } = useDraft();
  return useSyncExternalStore(subscribe, getState, getState);
}

interface Picture {
  /** Where it can be shown from. Undefined while it loads, null when it could not be had, and `gone` once it is deleted. */
  source: PictureSource | 'gone' | null | undefined;
  fail: () => void;
  retry: () => void;
}

export function usePicture(id: string): Picture {
  const { api, pictures } = useAttachments();
  const [source, setSource] = useState<Picture['source']>(() => pictures.known(id));
  const [tries, setTries] = useState(1);

  useEffect(() => pictures.show(id), [id, pictures]);

  useEffect(() => {
    let isOver = false;
    const show = (next: Picture['source']) => {
      if (!isOver) setSource(next);
    };
    pictures.load(id).then(show, (error) => show(isGone(error) ? 'gone' : null));
    return () => {
      isOver = true;
    };
  }, [id, pictures, tries]);

  return {
    source,
    fail: () => {
      pictures.drop(id);
      setSource(null);
      // A phone loads it by itself, and does not say what went wrong.
      void api.isThere(id).then((isThere) => {
        if (!isThere) setSource('gone');
      });
    },
    retry: () => {
      setSource(undefined);
      setTries(tries + 1);
    },
  };
}
