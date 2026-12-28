import {
  type ComponentRef,
  memo,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { AppState, Platform, Pressable, TextInput, type TextInputKeyPressEvent, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { DictationQuestion, Hearing, SpokenText } from '@/components/chat/dictation';
import { DraftFiles } from '@/components/chat/draft-files';
import { SEND_BUTTON_ID } from '@/components/chat/take-off';
import { IconButton, type IconButtonProps } from '@/components/ui/button';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { EASE_OUT, Press, Reveal, SPRING } from '@/components/ui/motion';
import { cn, FOCUS_RING, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { useDictation } from '@/hooks/use-dictation';
import { useShortcut } from '@/hooks/use-shortcut';
import { TOO_MANY } from '@/lib/attachments/draft';
import { MOST_FILES } from '@/lib/attachments/file-kind';
import { FILE_SOURCES, type FileSource, PickError } from '@/lib/attachments/pick';
import { draftOf } from '@/lib/chat/kept';
import type { Attachment, ReplyStatus, UserMessage } from '@/lib/chat/types';
import { joined } from '@/lib/dictation/session';
import { forgetFirstTask, readFirstTask } from '@/lib/first-task';
import { agreeToDictation, useHasAgreedToDictation } from '@/lib/preferences';
import { HAS_KEYBOARD } from '@/lib/touch';
import { useDraft, useDraftState } from '@/providers/attachments-provider';

export interface ComposerHandle {
  /** Puts a message back that did not get through. */
  putBack: (message: UserMessage) => void;
}

interface ComposerProps {
  ref?: Ref<ComposerHandle>;
  userId: string;
  isReady: boolean;
  replyStatus: ReplyStatus | null;
  onSend: (text: string, attachments: Attachment[]) => void;
  onPause: () => void;
  onResume: () => void;
  /** Another screen is not in front of it. */
  isShown: boolean;
  isOnCall: boolean;
  /** No call has the microphone. */
  isMicrophoneFree: boolean;
  onCall: () => void;
  onHangUp: () => void;
}

/** The server allows the same. */
const MAX_LENGTH = 20_000;
/** The button is 36px in 8px of space, so its curve runs along the corner of the glass. */
const RADIUS = 26;
const LINE_HEIGHT = 40;
/** Seven lines. What is longer scrolls. */
const MOST_HEIGHT = 168;
/** After the last letter. Writing with each one would be work for nothing. */
const KEEP_AFTER_MS = 400;

/**
 * iOS puts all the extra room of a line height above the text, and Android none of it around the
 * placeholder. So there the text keeps its own height, 1.22 of its size, with the same room around it.
 */
const CENTERED = Platform.OS !== 'web' && {
  paddingVertical: (LINE_HEIGHT - 16 * 1.22) / 2,
  includeFontPadding: false,
  textAlignVertical: 'center' as const,
};

const DEAF = 'Nothing comes from the microphone. Check that it is on, and that no other app is using it.';
const AWAY = 'No connection right now. What you say is kept, and written down once it is back.';

export const MESSAGE_BOX_ID = 'message-box';

/** Remembered, because the screen renders again with each word of a reply. */
export const Composer = memo(function Composer({
  ref,
  userId,
  isReady,
  replyStatus,
  onSend,
  onPause,
  onResume,
  isShown,
  isOnCall,
  isMicrophoneFree,
  onCall,
  onHangUp,
}: ComposerProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const actionRef = useRef<ComponentRef<typeof Pressable>>(null);
  const isMotionReduced = useReducedMotion();
  // A visitor can type their first task before they have an account, and a page can be gone before it is sent.
  const [kept] = useState(() => draftOf(userId));
  const [text, setText] = useState(() => [readFirstTask(), kept.text].filter(Boolean).join('\n\n'));
  const [isFocused, setIsFocused] = useState(false);
  const [height, setHeight] = useState(LINE_HEIGHT);
  const draft = useDraft();
  const { files, notice } = useDraftState();
  const [isPicking, setIsPicking] = useState(false);
  /** The user has sent the message, and a file of it is still on its way to the server. */
  const [isWaiting, setIsWaiting] = useState(false);
  const [hasSpoken, setHasSpoken] = useState(false);
  const [speechProblem, setSpeechProblem] = useState<string | null>(null);
  /** The user has to know first where their voice goes. */
  const [isAsking, setIsAsking] = useState(false);
  const hasAgreed = useHasAgreedToDictation(userId);
  const dictation = useDictation(userId, ({ text: spoken, problem }) => {
    setText((now) => joined(now, spoken));
    setSpeechProblem(problem);
  });
  const spoken = dictation.state;
  const phase = spoken?.phase;
  const trimmedText = text.trim();
  const hasContent = trimmedText !== '' || files.length > 0;
  const excess = trimmedText.length - MAX_LENGTH;
  const failed = files.filter(({ status }) => status === 'failed').length;
  const isUploading = files.some(({ status }) => status === 'uploading');
  const canSend = isReady && hasContent && excess <= 0 && failed === 0 && !isWaiting;

  useEffect(forgetFirstTask, []);

  // What is spoken is a draft too, as soon as it is finished.
  const drafted = spoken ? joined(text, spoken.text) : text;
  useEffect(() => {
    const timer = setTimeout(() => kept.keep(drafted), KEEP_AFTER_MS);
    // Nobody may ask us again before the page or the app is gone.
    const leaving = AppState.addEventListener('change', (state) => {
      if (state !== 'active') kept.keep(drafted);
    });
    return () => {
      clearTimeout(timer);
      leaving.remove();
    };
  }, [drafted, kept]);

  const { finish } = dictation;
  const finishDictation = useEffectEvent(finish);
  useEffect(() => {
    // Nobody sees any more that the microphone is on.
    if (!isShown) finishDictation();
  }, [isShown]);
  const isSpeaking = spoken !== null;
  const focusAtEnd = useEffectEvent(() => {
    // Not from another screen: whoever presses Enter there would send the message.
    if (!HAS_KEYBOARD || !isShown) return;
    const input = inputRef.current as unknown as HTMLTextAreaElement | null;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  });
  useEffect(() => {
    // Enter ends it, as it sends a message.
    if (phase === 'listening' && HAS_KEYBOARD) actionRef.current?.focus();
  }, [phase]);
  useEffect(() => {
    // The message box is a new one when it comes back.
    if (isSpeaking) return focusAtEnd;
  }, [isSpeaking]);
  // On another screen Escape is for what is there, and what was said is still being written.
  useShortcut('close', dictation.cancel, isSpeaking && isShown);

  useImperativeHandle(ref, () => ({
    putBack: ({ text: before, attachments = [] }) => {
      setText((now) => [before, now].filter((one) => one.trim()).join('\n\n'));
      draft.putBack(attachments);
      inputRef.current?.focus();
    },
  }), [draft]);

  function deliver() {
    onSend(trimmedText, draft.take());
    setText('');
    kept.keep('');
    setIsPicking(false);
    setSpeechProblem(null);
  }

  function handleSend() {
    if (!canSend) return;
    if (!isUploading) return deliver();
    draft.tell(null);
    setIsWaiting(true);
  }

  const sendOnceThere = useEffectEvent(() => {
    const { files, notice } = draft.getState();
    setIsWaiting(false);
    // Without a file that the server refused, it would not be the message that the user meant.
    const isWhole = notice === null && files.every(({ status }) => status === 'ready');
    if (isWhole && excess <= 0 && (trimmedText || files.length > 0)) deliver();
  });
  useEffect(() => {
    if (!isWaiting) return;
    let isOver = false;
    const check = () => {
      if (isOver || draft.getState().files.some(({ status }) => status === 'uploading')) return;
      // Sending it empties the draft, which would call this again.
      isOver = true;
      sendOnceThere();
    };
    const unsubscribe = draft.subscribe(check);
    // The last file may have arrived just before this listens.
    queueMicrotask(check);
    return () => {
      isOver = true;
      unsubscribe();
    };
  }, [draft, isWaiting]);

  async function pickFrom({ pick }: FileSource) {
    setIsPicking(false);
    try {
      draft.add(await pick());
    } catch (error) {
      console.warn(error);
      draft.tell(error instanceof PickError ? error.message : 'This could not be opened. Try again.');
    }
  }

  function handlePlus() {
    if (!isPicking && files.length >= MOST_FILES) return draft.tell(TOO_MANY);
    if (FILE_SOURCES.length === 1) void pickFrom(FILE_SOURCES[0]);
    else setIsPicking(!isPicking);
  }

  function speak() {
    setIsAsking(false);
    setIsPicking(false);
    setSpeechProblem(null);
    draft.tell(null);
    setHasSpoken(true);
    dictation.start();
  }

  function handleType(next: string) {
    setText(next);
    setSpeechProblem(null);
  }

  /** One button for the whole chat: it always does what makes sense now, or stays away. */
  function mainAction(): Pick<IconButtonProps, 'icon' | 'label' | 'onPress' | 'disabled'> {
    // The last words take a moment, and a button that goes grey for so long only flickers. A second tap does nothing.
    if (spoken) return { icon: 'check', label: 'Done speaking', onPress: finish };
    if (!hasContent && replyStatus === 'working') {
      return { icon: 'pause', label: 'Pause', onPress: onPause };
    }
    if (!hasContent && replyStatus === 'paused') {
      return { icon: 'play', label: 'Resume', onPress: onResume };
    }
    if (!hasContent && isOnCall) return { icon: 'hangUp', label: 'Hang up', onPress: onHangUp };
    if (!hasContent) return { icon: 'phone', label: 'Call Dolphin', onPress: onCall, disabled: !isReady };
    return { icon: 'arrowUp', label: 'Send', onPress: handleSend, disabled: !canSend };
  }

  function handleKeyPress(event: TextInputKeyPressEvent) {
    const { key, keyCode, shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
    // Safari says with the key code alone that Enter only picked a suggested word.
    const isPickingWord = isComposing || keyCode === 229;
    if (HAS_KEYBOARD && key === 'Enter' && !shiftKey && !isPickingWord) {
      event.preventDefault();
      handleSend();
    }
  }

  const action = mainAction();
  const isButtonShown = !action.disabled || hasContent || isSpeaking;
  const canSpeak = isReady && isMicrophoneFree && !spoken && !isWaiting;
  const problem =
    excess > 0
      ? `Too long to send. Shorten it by ${excess.toLocaleString()} characters.`
      : failed > 0 && !notice
        ? `${failed === 1 ? 'A file' : `${failed} files`} did not upload. Try again, or remove it.`
        : (notice ?? (spoken?.isDeaf ? DEAF : spoken?.isAway ? AWAY : speechProblem));

  return (
    <View>
      <Glass radius={RADIUS} isFocused={isFocused}>
        <Reveal>
          {files.length > 0 ? (
            <DraftFiles files={files} onRemove={draft.remove} onRetry={draft.retry} />
          ) : null}
        </Reveal>
        <Reveal>
          {isAsking && !hasAgreed && canSpeak ? (
            <DictationQuestion
              onAgree={() => {
                agreeToDictation(userId);
                speak();
              }}
              onDismiss={() => setIsAsking(false)}
            />
          ) : null}
        </Reveal>
        <Reveal>
          {isPicking ? <SourcePicker onPick={(source) => void pickFrom(source)} /> : null}
        </Reveal>
        <Pressable
          accessible={false}
          onPress={() => inputRef.current?.focus()}
          tabIndex={-1}
          className="flex-row items-end px-[7px] py-[5px] web:cursor-text web:outline-none">
          <View className="my-0.5 mr-1.5">
            {spoken ? (
              <IconButton icon="close" label="Cancel speaking" onPress={dictation.cancel} />
            ) : (
              <IconButton
                icon={isPicking ? 'close' : 'plus'}
                label={isPicking ? 'Close' : 'Attach photos and files'}
                onPress={handlePlus}
              />
            )}
          </View>
          <Animated.View
            style={[
              { flex: 1, height, overflow: 'hidden' },
              !isMotionReduced && {
                transitionProperty: 'height',
                transitionDuration: '200ms',
                transitionTimingFunction: EASE_OUT,
              },
            ]}>
            {spoken ? (
              <SpokenText
                before={text}
                state={spoken}
                mostHeight={MOST_HEIGHT}
                getLevel={dictation.getLevel}
                onHeight={(next) => setHeight(Math.min(MOST_HEIGHT, Math.max(LINE_HEIGHT, next)))}
              />
            ) : (
              <TextInput
                ref={inputRef}
                nativeID={MESSAGE_BOX_ID}
                accessibilityLabel="Message Dolphin"
                autoFocus={HAS_KEYBOARD && !hasSpoken}
                multiline
                onBlur={() => setIsFocused(false)}
                onChangeText={handleType}
                onFocus={() => setIsFocused(true)}
                onKeyPress={handleKeyPress}
                onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
                placeholder={replyStatus === 'waiting' ? 'Or say what to change' : 'Ask in any language'}
                placeholderTextColorClassName="accent-muted-foreground"
                className="absolute inset-x-0 top-0 max-h-[168px] min-h-10 pr-3 font-sans text-[16px] text-foreground web:py-2 web:leading-6 web:field-sizing-content web:resize-none web:caret-foreground web:outline-none"
                {...(Platform.OS === 'web' && { rows: 1 })}
                {...(Platform.OS === 'ios' && { selectionColorClassName: 'accent-foreground' })}
                style={CENTERED}
                value={text}
              />
            )}
          </Animated.View>
          {spoken ? <Hearing phase={spoken.phase} getLevel={dictation.getLevel} /> : null}
          {canSpeak ? (
            <View className="my-0.5 mr-1">
              <IconButton
                icon="mic"
                label="Speak your message"
                onPress={() => (hasAgreed ? speak() : setIsAsking(!isAsking))}
              />
            </View>
          ) : null}
          <Animated.View
            nativeID={SEND_BUTTON_ID}
            pointerEvents={isButtonShown ? 'auto' : 'none'}
            style={[
              { marginVertical: 2 },
              { opacity: isButtonShown ? 1 : 0, transform: [{ scale: isButtonShown ? 1 : 0.5 }] },
              !isMotionReduced && {
                transitionProperty: ['opacity', 'transform'],
                transitionDuration: isButtonShown ? ['160ms', '420ms'] : ['120ms', '160ms'],
                transitionTimingFunction: [EASE_OUT, isButtonShown ? SPRING : EASE_OUT],
              },
            ]}>
            <IconButton ref={actionRef} variant="primary" {...action} />
          </Animated.View>
        </Pressable>
      </Glass>
      {/* It is there before the words are, or a screen reader would not say them. */}
      <View accessibilityLiveRegion="polite">
        <Reveal>
          {problem ? (
            <Text variant="note" tone="destructive" className="pt-2 text-center tabular-nums">
              {problem}
            </Text>
          ) : null}
        </Reveal>
      </View>
    </View>
  );
});

/** On a phone, where photos, the camera and files are three different places. */
function SourcePicker({ onPick }: { onPick: (source: FileSource) => void }) {
  return (
    <View className="flex-row gap-2 px-2.5 pb-1 pt-2.5">
      {FILE_SOURCES.map((source) => (
        <Press
          key={source.title}
          accessibilityRole="button"
          onPress={() => onPick(source)}
          className={cn('flex-1 rounded-2xl', FOCUS_RING)}
          surfaceClassName={cn('h-16 items-center justify-center gap-1 rounded-2xl bg-muted', HOVER)}>
          <Icon name={source.icon} size={20} className="text-foreground" />
          <Text variant="status">{source.title}</Text>
        </Press>
      ))}
    </View>
  );
}
