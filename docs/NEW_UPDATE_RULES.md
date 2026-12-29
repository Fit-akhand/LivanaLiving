# START: only the new updates, one phase at a time

This app is **Livana Living**. The earlier update lists, up to 14/12/2026, are already done here. **Do not check, list or rebuild that old work.** Below are only the updates that came after it, in 10 phases. Reply to me in simple Hinglish or simple English.

## How to work
1. Save this text as `docs/NEW_UPDATE_RULES.md`. If I pasted all phases together, save each one in `docs/new-update-phases/`. Keep `docs/NEW_UPDATE_PROGRESS.md` with one line per phase: Not started / Working / Done.
2. Work on **one phase only**. Finish it, then start the next. For each phase:
   a. Read it and look only at the code it touches.
   b. If one of its items is already there, say so in one line and skip it. If it needs something from the older lists that is missing, tell me first.
   c. Build it in this app's own style, with tests.
   d. Run the backend tests and `vite build`. Look at the changed screens with made-up data at 375 px and on a computer, light and dark.
   e. Update the progress file and make one local commit on the work branch. Never push.
   f. Short report: what was built, what was skipped, test result, what I should check on my phone, and what must be done before going live.
3. Then go to the next phase by yourself. Stop and ask only when a test you cannot fix fails, a rule here goes against how this app works, existing data would have to change, or you need a key or a real detail from me.
4. If the chat restarts, read the two files above and continue from the first phase that is not done.

## Safety (always)
- New git branch. **No push, no deploy and no live data unless I ask for it in that message.**
- Only a local test database (a MongoDB replica set, because payments use transactions) and made-up people. Check the database address before starting the server. Messages stay in test mode. Do not change approved WhatsApp wording without asking me.
- Never copy another business's name, people, numbers, bank details, UPI IDs, keys or files into this app. No real details, passwords or keys in code, tests or git.
- New fields are optional, so old records keep working. Before a new unique index, count the records that would break it and ask me.
- Permissions are checked on the server, for the property concerned.

## Screens
Keep Livana's own colours, logo and fonts. Simple English, dates dd/mm/yyyy, whole rupees (₹1,23,456). "Today" is always the day in India. Every list needs loading, error with "Retry", and a helpful empty state.

## Do not build
Electricity or other extra bills · saving full Aadhaar numbers (last 4 digits only) · subscription plans or fees inside the app.

## Begin
Set up the files above, then start Phase 1.
