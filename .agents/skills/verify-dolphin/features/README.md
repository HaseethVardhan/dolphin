# What to verify

One file for each thing a user can do. When a change touches one, run its flow, and add what is new to its file.

| Feature | File | Flow |
| --- | --- | --- |
| Longer work goes on while the user chats, and answers by itself | [longer-work.md](longer-work.md) | `work`, `away` |
| Several things at once | [several-things.md](several-things.md) | `several` |
| Stopping and changing work | [stop-and-change.md](stop-and-change.md) | `stop`, `change` |
| Talking with Dolphin on a call | [voice-calls.md](voice-calls.md) | `call` |
| Speaking a message | [speaking.md](speaking.md) | `speak` |
| Sending photos and files | [photos-and-files.md](photos-and-files.md) | `files` |
| Meeting Dolphin for the first time, and deleting everything | [welcome.md](welcome.md) | `welcome` |
| Reading and sending mail in Gmail | [mail.md](mail.md) | `mail` |
| Approving what Dolphin does in connected apps | [approvals.md](approvals.md) | `approve` |
| Hearing of things while doing something else | [notifications.md](notifications.md) | `notify.mjs` |
| Using it with the keyboard | [keyboard.md](keyboard.md) | `keys` |

Before every flow: `up.sh` has run and the doctor says `ok` five times. A flow that cannot be run is reported as not verified, with the command and what was missing. It is not covered by another one.
