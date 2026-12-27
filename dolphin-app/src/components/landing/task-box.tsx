import { useRouter } from 'expo-router';
import { type FormEvent, useId, useState } from 'react';

import { useStart } from '@/components/landing/use-start';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';
import { keepFirstTask } from '@/lib/first-task';

interface TaskBoxProps {
  className?: string;
  placeholder?: string;
}

/** Takes the first task before there is an account. It waits in the message box of the chat. */
export function TaskBox({ className, placeholder = 'What do you need done?' }: TaskBoxProps) {
  const router = useRouter();
  const { isSignedIn, href } = useStart();
  const [task, setTask] = useState('');
  const noteId = useId();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (task.trim()) keepFirstTask(task.trim());
    router.push(href);
  }

  return (
    <form onSubmit={handleSubmit} className={cn('w-full max-w-[540px]', className)}>
      <div className="task-box flex items-center gap-2 rounded-full border border-border-strong bg-card py-1.5 pl-6 pr-1.5 shadow-dock transition-colors duration-150 focus-within:border-foreground">
        <input
          type="text"
          value={task}
          onChange={(event) => setTask(event.target.value)}
          aria-label="Your task"
          aria-describedby={noteId}
          autoComplete="off"
          enterKeyHint="go"
          maxLength={2000}
          placeholder={placeholder}
          className="h-11 min-w-0 flex-1 bg-transparent text-[17px] text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          className="key flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground max-sm:w-11 max-sm:px-0">
          <span className="max-sm:sr-only">Hand it over</span>
          <Icon name="arrowRight" className="text-primary-foreground" />
        </button>
      </div>
      <p id={noteId} className="mt-3 pl-6 text-[14px]/[20px] text-soft-foreground">
        {isSignedIn
          ? 'It will be waiting in your chat.'
          : 'You sign in first. Your task comes with you.'}
      </p>
    </form>
  );
}
