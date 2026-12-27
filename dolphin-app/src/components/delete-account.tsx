import { DeleteForGood } from '@/components/delete-data';

/** The app stores ask for this one: it takes the sign-in too. */
export function DeleteAccount({ userId }: { userId: string }) {
  return (
    <DeleteForGood
      userId={userId}
      title="Delete my account"
      what="Your chat, files, memories, reminders and your sign-in. Your apps are disconnected. Nothing brings it back."
      path="/account"
      failed="Your account was not deleted"
      farewell={{ title: 'Your account is deleted', advice: 'Thank you for trying Dolphin.' }}
    />
  );
}
