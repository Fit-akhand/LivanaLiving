# Every item in Phases 1 to 10

Checked on 29/12/2026 on the branch `new-updates`. 458 of 458 tests pass.

| Phase | Item | State |
|---|---|---|
| 1 | Rent and Payments 50 at a time, search and totals over everything | Done |
| 1 | 6-letter error codes, cleaned and kept 30 days, "Problems in the app" | Done |
| 1 | A database failure does not sign people out | Done |
| 1 | `/api/health` asks the database | Done |
| 1 | `/privacy` and `/terms`, linked on the sign-in page | Done. **The owner has not read the wording yet** |
| 1 | Account deletion, asked by the resident and answered by the owner | Done |
| 1 | Packages updated, tests on GitHub at every push | Done |
| 2 | ₹0 security now, "Security still to come", one Pending figure everywhere | Done |
| 2 | One payment saved once, all together or not at all | Done |
| 2 | One bed, one person | Done |
| 3 | Cards with buttons, Collect rent and Search on every page, Back closes a sheet, equal + menu, filters, tabs, 44 px buttons | Done |
| 3 | Menu groups fold and are remembered | Already there |
| 4 | Complaints: own only, messages, photos, time to fix, "Is it fixed now?" | Done |
| 4 | Send reminders by hand, one a day per person | Done. WhatsApp delivery was **not tried with the real Twilio account** |
| 4 | Meal count, room list with damage, residents from Excel | Done |
| 5 | Who paid, transaction number, private bill, "No bill" from ₹500 | Done |
| 5 | Changes kept, cancelled with a reason | Already there, history of changes added |
| 5 | Tap a total to see the breakdown | Done |
| 6 | Employee details and papers, salary "Not confirmed" | Done |
| 6 | Managers are employees too, script with a dry run | Done. **Script not run on live data** |
| 6 | Salary advances | Done at `/salary-advances`, because `/advances` was already Advance rent |
| 6 | Salary by employee and month, people who left, mark as left | Done |
| 7 | Cash with managers and handovers | Done |
| 7 | End of day, closing, Excel | Done. The Excel download was **not tried on a real phone** |
| 8 | Accountant sign-in, closed by default | Done |
| 8 | Accounts home, checking expenses, counting cash, questions | Done |
| 8 | `ACCOUNTS_FROM` | Built. **Livana's date is still needed** |
| 9 | Bank accounts by name, statement read on the device | Done. Tried with made-up files; **not with a real file from Livana's bank** |
| 9 | Matching both ways, choosing, explaining, asking, recording | Done |
| 9 | Month end, approval, lock everywhere, history, Excel for the CA | Done |
| 10 | PLATFORM_ADMIN by script, page `/admin` hidden from everyone else | Done |
| 10 | On, View only, Paused, with reason and history, checked on every request | Done |
| 10 | Switches: New bookings, Online payments | Done. The second shows only when a Razorpay key is set |
| 10 | One full story, figures agree at every step | Done (`backend/tests/fullStory.e2e.test.js`) |
| 10 | Other people's data refused | Done (`backend/tests/privacy.e2e.test.js`), one exception below |
| 10 | Going live | Plan written (`docs/GOING_LIVE.md`), **waiting for the owner's yes** |

## The one exception
A manager who may verify payments gets the bare transaction numbers of all properties, without names or amounts.
Bank matching needs them, because one bank account may serve several properties. It was like this before and was
not changed.

## How the admin's switch behaves
- Open in every state: sign-in, sign-out, the status and `/api/health`.
- A payment a resident already made through Razorpay is still saved while paused, or it would be lost.
- The daily run (bills, late fees, reminders) does nothing on View only and Paused.
- With New bookings off, requests that people already sent and paid for can still be answered.
