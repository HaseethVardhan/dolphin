# Keyboard

Run `drive.mjs keys` with `WIDTH=1280`. It takes about 20 seconds.

It proves that ⌘K opens every screen and command and gives the focus back, that a draft stays, that Escape pauses a reply, that ⌘\ opens and closes the menu, and that ⌘↵ approves what is asked, once, and only then: not with other keys, and not while something is written.

`src/lib/shortcuts.test.ts` covers Windows, and keyboards with other letters. The apps have no shortcuts.
