# Progress

- Phase 1: Ready for more residents - Done
- Phase 2: Security still to come, and money saved only once - Done
- Phase 3: Phone screens and even design - Done
- Phase 4: Complaints, reminders, meals, room list, Excel import - Done
- Phase 5: Expenses: who paid, bill, and tap to see the breakdown - Done
- Phase 6: Employees, advances and salary entries - Done
- Phase 7: Cash with managers and End of day - Done
- Phase 8: Accountant sign-in and checks - Done
- Phase 9: Bank statement and month end - Done
- Phase 10: Admin control, full check and going live - Done (going live waits for the owner's yes)

## Before going live
- Phase 1: the owner reads the wording of /privacy and /terms (`frontend/src/pages/public/LegalPages.jsx`).
- Phase 1: a manager needs View payments, Collect rent or View dues to open Rent, and View payments to open Payments.
- Phases 1 and 2: with the owner's yes, run `backend/scripts/checkBeforeIndexes.js` on the live database (it only reads). Every count must be 0 before the new indexes go on.
- Phase 2: "Pending" now includes security. Residents whose booking or deposit says more was agreed than received will show it.
- Phase 4: on the live site a resident can still read other residents' complaints by changing the address. It is fixed here and closes when this is deployed.
- Phase 4: new unique indexes are only on new, empty collections (reminder days, meals, room lists). Nothing to check.
- Phase 5: the owner sets Rent rules → "Name for online payments" first. Until then online expenses show "Not written".
- Phase 5: nothing old is changed. Older expenses from ₹500 without a bill will show "No bill", and who paid shows "Not written".
- Phase 6: with the owner's yes, run `backend/scripts/addManagersToEmployees.js` on the live database: first as it is (it only looks), then with `--apply`. It gives each manager one employee record. Then write each manager's salary and joining date.
- Phase 6: `checkBeforeIndexes.js` also counts sign-ins with two employee records. It must be 0.
- Phase 6: "Mark attendance" now also shows employees' personal details and documents. Check which managers have it.
- Phase 7: open Cash and press "Start counting" for each manager, with the day and the cash they held that morning. Until then nothing is counted.
- Phase 8: the owner gives the start date for checks; set it on the server as `ACCOUNTS_FROM` (YYYY-MM-DD). Until then an accountant can look, but not check.
- Phase 8: the owner adds the accountant in Accounts check, Accountant, and chooses their properties.
- Phase 9: the owner adds each bank account by name in Accounts check, Bank (never the number). The accountant can then read statements.
- Phase 9: nothing is locked until the accountant sends a month. The first month is the month of `ACCOUNTS_FROM`.
- Phase 9: the new unique indexes are only on new, empty collections (bank lines, month ends). Nothing to check.
- Phase 10: the plan is in `docs/GOING_LIVE.md`, and every item is in `docs/NEW_UPDATE_TABLE.md`.
- Phase 10: agree in writing with the owner what is paused, and after how many days' notice, before `/admin` is ever used.
