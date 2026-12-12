# Livana Living

Management app for Livana Living Pvt Ltd: accommodation for students and working professionals.
*Your comfort, our commitment.*

Express + MongoDB API (`backend/`), React + Tailwind web app (`frontend/`), Capacitor phone apps
(`frontend/android`, `frontend/ios`).

## Run it on this computer

Local database (once). A single-node replica set is required because payment checks use transactions.

```bash
docker run -d --name livana-mongo --restart unless-stopped -p 127.0.0.1:27019:27019 -v livana-mongo-data:/data/db mongo:7 --replSet rs0 --port 27019 --bind_ip_all
```

```bash
docker exec livana-mongo mongosh --port 27019 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27019"}]})'
```

Settings: copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`, then
set long random values for `JWT_SECRET`, `SETUP_TOKEN` and `CRON_SECRET`.

```bash
npm run dev:backend
```

```bash
npm run dev:frontend
```

| Part | Address |
| --- | --- |
| Web app | http://localhost:5183 |
| API | http://localhost:5011 |
| Database | `mongodb://127.0.0.1:27019/livana_living_local` |

WhatsApp, SMS and e-mail are in **console** mode: messages are printed in the API log and nothing is sent.
One-time codes appear there too.

## Set up the real business

The property details are in `backend/src/setup/livanaProperties.js` (confirmed on 29 November 2026).

```bash
npm run setup:livana --prefix backend
```

It asks for the owner's name, e-mail, mobile number and a password, creates 3 properties, 33 rooms and 66
beds, and adds no residents. It works only on a database on this computer and is safe to run again. Then
start the app (above) and sign in. The owner sets **Prices & facilities** and **Payment settings** in the app.

## Expenses and advance rent

- **Expenses** keep who added each entry, who changed it and what changed, and where the money went
  ("Paid to / where"). Wrong entries are voided, not deleted. **Expenses → Summary** adds up a month, the
  financial year or any two dates by property, category, payee and person, with an Excel (CSV) file and print.
- **Advance rent** is rent paid early. Only the owner, and managers who may verify payments, can take it. It
  pays unpaid rent first and then each new month by itself. What is left can be given back; only the owner can
  cancel a wrong entry, and only while none of it has been used. The resident sees their balance under **Rent**.

## Rent cycle, collection and corrections

- **Rent day per resident**: Resident → *Update profile* sets rent and due day (1–28). Only unpaid bills from this
  month on change, and the change is logged. Bills are made on the due day (or up to 7 days early if reminders are set).
- **Monthly collection** = rent paid for that month's bills + security deposit received that month (money
  adjusted from a deposit is not counted). The dashboard and reports use the same rule. Dues are counted up to the chosen month.
- **Advance rent** is for a chosen month (*For rent from*). It can be edited, deleted (cancelled) or taken back.
- **Fix a payment**: amount, method (cash/UPI), date and month can be corrected; online, advance and
  deposit-adjusted payments cannot. Every fix is kept in the payment's history.
- **Quick booking / quick move-in** need only name and phone. **Shift resident** moves a resident to another bed.
- **Add missing beds**: Room map shows a warning; or run `node backend/scripts/addMissingBeds.js --dry-run` first.
- **UPI QR picture**: the owner can upload their own QR image (up to 400 KB) in Payment settings.
- **Re-invite** (resident, manager, staff) sends a fresh sign-in link. Sign-in stays on for 2 days after last use.
- **Dates** are shown and typed as dd/mm/yyyy.
- **Install as an app**: open the site on a phone and use "Add to Home Screen" (PWA).
- **CI**: `.github/workflows/ci.yml` runs backend tests (throwaway Mongo replica set) and the frontend build.

## Newer rules (second list)

- Rent cycle follows the move-in day: days 1–14 are due on the 1st, days 15–31 on the 15th. New agreements end in line with that cycle.
- A move-out notice needs a reason. If it is less than one month, the security is kept unless the owner or manager returns it anyway.
- **Add resident** (room map, empty bed) is for someone who already lives here.
- One amount can pay several months, oldest first. One UTR may be reused by the same resident only; **Check a UTR** compares it with the bank statement.
- A discount, adjustment or "adjust from security" always needs a note.
- Sign-in has **no waiting time** after wrong passwords, so use strong passwords.
- "Try demo" guests can work with made-up data, but not settings, invitations or uploads, and nothing is ever sent.

## Agreements, signatures and resident photos

- **Renew agreement** asks only for the number of months. The terms come from the last signed agreement and
  start the day after it ends; room, bed, rent and rent day are the ones in force today, and any difference is
  shown. Both sides sign again, and the end date moves only then.
- A resident can **ask** to extend (months and an optional message) under **My stay** or **Documents**. It
  appears at the top of **Agreements ending** and on the resident's page. Whoever may make the agreement
  renews (months filled in, and changeable) or says no with a reason. Asking changes nothing by itself.
- Each signature shows its date and time (Indian time).
- Residents can **view** their photo, ID and agreements, not add or change them. They can add and change a
  separate **profile picture** under **Profile**.

## Maintenance (admin) login

For whoever looks after the app. Create it after the setup above, with your own e-mail and mobile number:

```bash
npm run admin:create --prefix backend
```

It sees what the owner sees and can switch to look at a manager's, staff member's or resident's screens
(look only). It cannot change payment details, prices, rent, agreements or accounts, record or approve money,
or delete anything. The owner sees what it did, and can switch it off, on the **Organization** page.

## Try it with made-up data

A separate database, `livana_demo`, with an owner, managers, staff and a resident. The real database is not
touched. Sign-in details are written to `local-demo-logins.txt`.

```bash
npm run demo:seed --prefix backend
```

Then start the API with this command in place of `npm run dev:backend` (only one of the two can run at a time):

```bash
npm run demo:api --prefix backend
```

## Tests

```bash
npm test
```

The end-to-end tests are skipped unless `E2E_MONGO_URI` points at a **temporary** replica set. The database
named there is emptied, and its name must contain `e2e`.

## Logo and icons

All logo, favicon and app-icon files are made from `frontend/public/livana-logo.jpg`:

```bash
python3 frontend/scripts/make-brand-assets.py
```

## Phone apps

Put the address of Livana Living's own server in `frontend/.env.app`, then run `npm run build:app` inside
`frontend/`. Open `frontend/android` in Android Studio or `frontend/ios/App/App.xcodeproj` in Xcode.

## Rules

- Never put real keys, bank details or resident data in the code, in seeds, in tests or in git.
- Bank account and UPI details are typed into the app by the owner.
- The agreement wording and the food menu offered by the app are **samples**. Replace them before use.
