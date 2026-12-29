# Going live: the plan

Nothing here is done yet. Each step on live data waits for a clear yes.

## 0. What goes live
The branch `new-updates`: Phases 1 to 10, and two older commits that are not on `main` yet: `fb07068` (owner list) and
`269d347` (salary on WhatsApp, salary and attendance files). Merging into `main` is what deploys.

## 1. What changes
- **Owner:** new pages Cash, End of day, Accounts check, Salary advances, Send reminders, Deletion requests, Add residents from Excel. "Pending" now also counts security still to come, so it will be higher.
- **Managers:** they must say who paid each cash expense, hand cash over in the app, and close each day. To open Rent they need View payments, Collect rent or View dues. To open Payments they need View payments.
- **Residents:** they answer "Is it fixed now?", say which meals they skip, agree to the room list, and can ask to delete their account.
- **Accountant:** a new sign-in that can look, check, count and ask, but never change money.
- **Security:** today a resident can read other residents' complaints on the live site by changing the address. This closes it.

## 2. Backup first, and how to go back
1. Make a full copy of the live database with `mongodump` (it is not installed on this Mac; the `mongo:7` Docker image has it), and open the copy once in a local test database to see that it works. (In Atlas, see also if the plan has its own backups.)
2. Note the deployment that is live now in Vercel.
3. To go back: Vercel → Deployments → that one → Instant Rollback. The database can stay as it is: new fields are extra, and the old app ignores them. Restore the copy only if data itself went wrong, because everything entered since then would be lost.

## 3. Database steps, in this order
| | Step | Changes data? |
|---|---|---|
| 1 | `backend/scripts/checkBeforeIndexes.js`: every count must be 0. If not, stop and look at those records | No, only reads |
| 2 | Deploy. The app makes the new indexes by itself when it starts | Adds indexes |
| 3 | Look in the Vercel log for index errors | No |
| 4 | `backend/scripts/addManagersToEmployees.js` as it is: read the list | No, dry run |
| 5 | The same with `--apply` | Adds one employee record per manager |
| 6 | `backend/scripts/createPlatformAdmin.js`: you run it yourself in a terminal, because it asks for the password | Adds one sign-in |

Step 1 must come before step 2 and before pushing any branch, because a Vercel preview may use the same live database: with doubles in the data, an "only one" index is not made.

## 4. Server settings you enter yourself in Vercel
- `ACCOUNTS_FROM` = the first day the accountant checks, as YYYY-MM-DD. New. Months are closed from that month on.
- Already used, only look that they are there: `MONGODB_URI`, `JWT_SECRET`, `CRON_SECRET`, `FRONTEND_URL`, the Cloudinary keys and the mail settings.
- WhatsApp and SMS were in test mode when last looked at (14/12/2026). They stay so until Livana's own Twilio keys and approved texts are in. Until then a reminder reaches only people who use the app.
- Leave the Razorpay keys empty, if rent goes straight to the company's account.

## 5. In the app afterwards
1. Rent rules → "Name for online payments".
2. Cash → "Start counting" for each manager, with the day and the cash they held.
3. Employees → salary and joining date of each manager (they begin as "Not confirmed").
4. Managers → who may see payments, employees' papers and salaries.
5. Accounts check → Bank → add each account by name, never the number.
6. Accounts check → Accountant → add the accountant and choose the properties.

## 6. The first 10 minutes
1. `/api/health` says connected.
2. Sign in as owner, as one manager and as one resident.
3. Dashboard: rent collected this month is the same as before. Pending is higher only by the security still to come.
4. Open Rent, Payments, Expenses, one resident and one receipt.
5. Open a photo or ID paper that was saved before.
6. As a resident, open your own complaint, then put another number in the address: it must be refused.
7. Look at Change log → "Problems in the app" and at the Vercel log.
8. `/admin` as the owner says the page does not exist. As the admin it opens and shows On.

## Before the first pause
Agree in writing with the owner what "View only" and "Paused" mean, and after how many days' notice they may be used.
