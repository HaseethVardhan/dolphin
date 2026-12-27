import { useRouter } from 'expo-router';
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { MESSAGE_BOX_ID } from '@/components/chat/composer';
import { SECTIONS } from '@/components/shell/sections';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Keys } from '@/components/ui/keys';
import { Press } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { runShortcut, shortcutLabel, useShortcut } from '@/hooks/use-shortcut';
import { findCommands } from '@/lib/commands';
import { setPreference, usePreference } from '@/lib/preferences';
import { useCall } from '@/providers/call-provider';

interface Command {
  label: string;
  /** Other words that people look for it with. */
  words: string;
  icon: IconName;
  keys?: string | null;
  run: () => void;
}

const WORDS: Record<(typeof SECTIONS)[number]['href'], string> = {
  '/chat': 'messages home',
  '/tasks': 'reminders schedule due',
  '/memory': 'facts remember forget',
  '/connections': 'apps plugins gmail calendar drive docs sheets github linkedin approve',
  '/settings': 'account notifications voice sign out keyboard shortcuts delete',
};

/** The chat may only be coming into sight now, and what is hidden cannot be focused, so this tries for a moment. */
function writeMessage(tries = 30) {
  const box = document.getElementById(MESSAGE_BOX_ID);
  box?.focus();
  if (tries > 0 && document.activeElement !== box) requestAnimationFrame(() => writeMessage(tries - 1));
}

function useCommands(): Command[] {
  const router = useRouter();
  const theme = usePreference('theme');
  const { state, call, session } = useCall();
  const isOnCall = state !== null && state.phase !== 'ended';

  return [
    {
      label: 'Write to Dolphin',
      words: 'message chat ask new task',
      icon: 'arrowRight',
      run: () => {
        router.navigate('/chat');
        writeMessage();
      },
    },
    isOnCall
      ? { label: 'Hang up', words: 'call end stop', icon: 'hangUp', run: session.hangUp }
      : { label: 'Call Dolphin', words: 'voice talk phone speak', icon: 'phone', run: call },
    ...SECTIONS.map(({ href, label, icon }) => ({
      label: `Go to ${label}`,
      words: WORDS[href],
      icon,
      run: () => router.navigate(href),
    })),
    {
      label: 'Open or close the menu',
      words: 'sidebar navigation hide show',
      icon: 'menu',
      keys: shortcutLabel('menu'),
      run: () => runShortcut('menu'),
    },
    ...(['light', 'dark', 'system'] as const)
      .filter((next) => next !== theme)
      .map((next): Command => ({
        label: next === 'system' ? 'Follow the look of the system' : `Use the ${next} look`,
        words: 'theme appearance mode night day automatic',
        icon: next === 'light' ? 'sun' : next === 'dark' ? 'moon' : 'sliders',
        run: () => setPreference('theme', next),
      })),
  ];
}

/** Every screen and what can be done from anywhere, for those who keep their hands on the keyboard. */
export function CommandMenu() {
  const [isOpen, setIsOpen] = useState(false);
  useShortcut('commands', () => setIsOpen(!isOpen));

  return isOpen ? <Dialog onClose={() => setIsOpen(false)} /> : null;
}

/** It opens and closes without any movement, because it is used in passing. */
function Dialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const found = findCommands(useCommands(), query);
  const current = Math.min(index, found.length - 1);
  const optionId = (at: number) => `${listId}-${at}`;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    // Before it leaves the page, or the browser does not give the focus back to what had it.
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: 'nearest' });
  }, [current, listId]);

  function choose({ run }: Command) {
    // First, or the browser would take the focus away again from where it leads.
    dialogRef.current?.close();
    onClose();
    run();
  }

  function handleKeyDown(event: KeyboardEvent) {
    const { key, nativeEvent } = event;
    if (nativeEvent.isComposing || nativeEvent.keyCode === 229) return;
    if (key === 'Enter' && found[current]) choose(found[current]);
    else if (key === 'ArrowDown' && found.length > 0) setIndex((current + 1) % found.length);
    else if (key === 'ArrowUp' && found.length > 0) setIndex((current - 1 + found.length) % found.length);
    else if (key === 'Home' && !query) setIndex(0);
    else if (key === 'End' && !query) setIndex(found.length - 1);
    // There is nothing else in here to go to.
    else if (key !== 'Tab') return;
    event.preventDefault();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Commands"
      // Escape. The browser says that it is closed only a moment later.
      onCancel={onClose}
      onClose={onClose}
      onPointerDown={({ target, currentTarget }) => {
        if (target === currentTarget) onClose();
      }}
      className="mx-auto mt-[16vh] w-[min(560px,92vw)] overflow-hidden rounded-[20px] border border-border bg-card p-0 text-foreground shadow-float backdrop:bg-black/20 dark:backdrop:bg-black/50">
      <div className="flex h-[52px] items-center gap-3 border-b border-border px-4">
        <Icon name="search" className="text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={found.length > 0 ? optionId(current) : undefined}
          aria-label="Find a screen or command"
          autoComplete="off"
          spellCheck={false}
          placeholder="Find a screen or command"
          value={query}
          onChange={({ target }) => {
            setQuery(target.value);
            setIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent font-sans text-[16px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div id={listId} role="listbox" aria-label="Commands" className="max-h-[min(440px,60vh)] overflow-y-auto p-2">
        {found.map((command, at) => (
          <div
            key={command.label}
            id={optionId(at)}
            role="option"
            aria-selected={at === current}
            // Not when the list moves under a mouse that lies still.
            onPointerMove={() => setIndex(at)}
            onClick={() => choose(command)}
            className={cn(
              'flex h-10 cursor-pointer items-center gap-3 rounded-xl px-3',
              at === current && 'bg-accent',
            )}>
            <Icon name={command.icon} className="text-soft-foreground" />
            <Text variant="label" className="flex-1">
              {command.label}
            </Text>
            {command.keys ? <Keys>{command.keys}</Keys> : null}
          </div>
        ))}
      </div>
      <div role="status">
        {found.length === 0 ? (
          <p className="px-5 pb-5 pt-1 font-sans text-[14px]/[20px] text-soft-foreground">
            {`Nothing here is called “${query.trim()}”. You can ask Dolphin for it in the chat.`}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}

/** In the menu, so that the shortcut can be found without knowing it. */
export function CommandButton() {
  const keys = shortcutLabel('commands');
  if (!keys) return null;

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel="Find a screen or command"
      onPress={() => runShortcut('commands')}
      className={cn('rounded-xl', FOCUS_RING_INSET)}
      surfaceClassName="h-9 flex-row items-center gap-3 pl-3.5 pr-3 opacity-85 transition-opacity duration-200 hover:opacity-100 dark:opacity-70">
      <Icon name="search" className="text-soft-foreground" />
      <Text variant="label" tone="soft" className="flex-1">
        Find
      </Text>
      <Keys>{keys}</Keys>
    </Press>
  );
}
