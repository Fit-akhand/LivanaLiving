# Progress

- Phase 1: Ready for more residents - Done
- Phase 2: Security still to come, and money saved only once - Done
- Phase 3: Phone screens and even design - Done
- Phase 4: Complaints, reminders, meals, room list, Excel import - Done
- Phase 5: Expenses: who paid, bill, and tap to see the breakdown - Done
- Phase 6: Employees, advances and salary entries - Working
- Phase 7: Cash with managers and End of day - Not started
- Phase 8: Accountant sign-in and checks - Not started
- Phase 9: Bank statement and month end - Not started
- Phase 10: Admin control, full check and going live - Not started

## Before going live
- Phase 1: the owner reads the wording of /privacy and /terms (`frontend/src/pages/public/LegalPages.jsx`).
- Phase 1: a manager needs View payments, Collect rent or View dues to open Rent, and View payments to open Payments.
- Phases 1 and 2: with the owner's yes, run `backend/scripts/checkBeforeIndexes.js` on the live database (it only reads). Every count must be 0 before the new indexes go on.
- Phase 2: "Pending" now includes security. Residents whose booking or deposit says more was agreed than received will show it.
- Phase 4: on the live site a resident can still read other residents' complaints by changing the address. It is fixed here and closes when this is deployed.
- Phase 4: new unique indexes are only on new, empty collections (reminder days, meals, room lists). Nothing to check.
- Phase 5: the owner sets Rent rules → "Name for online payments" first. Until then online expenses show "Not written".
- Phase 5: nothing old is changed. Older expenses from ₹500 without a bill will show "No bill", and who paid shows "Not written".
