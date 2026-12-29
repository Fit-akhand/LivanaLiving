# PHASE 10: Admin control, full check and going live

## 10.1 Admin control (for me, above the owner)
- New role PLATFORM_ADMIN, made only by a script that asks for the password when it runs. The owner cannot see or change this account. Page `/admin`, hidden from everyone else.
- **One click for the whole app:** On · View only (everyone sees, nobody changes) · Paused (only I can enter; everyone else sees "The service is paused"). Pausing asks first. Nothing is deleted, and one click starts it again.
- Two switches: New bookings (also stops public reservations), and Online payments (only if a gateway exists here).
- A reason, and a history of what, who and when. Checked on the server for every request; sign-in, sign-out, status and health stay open.
- **No plans, fees or payment dates anywhere.** It never pauses by itself.
- Remind me to agree in writing with the owner first: what is paused, and after how many days' notice.

## 10.2 Full check
- Table of every item in Phases 1 to 10: done, already there, or not done and why.
- One full story with made-up people: move-in with part security → payment → cash expense → advance and salary → handover → End of day → accountant check → bank statement → month end approved and locked → notice → settlement. The dashboard, cash and month end must agree at each step.
- Try to open other people's data as resident, manager, accountant and signed out. All must be refused.

## 10.3 Going live: write the plan, then wait for my yes
1. What changes for the owner, managers and residents.
2. Backup first, and how to go back.
3. New indexes and one-time scripts in order, each with a dry run and counts.
4. Server settings and keys I must enter myself.
5. What to set in the app afterwards: name for online payments, cash start for each manager, bank account names, the accountant and their properties, salaries not confirmed.
6. What to check in the first 10 minutes.

**Do not push, deploy or run anything on live data until I say yes in that message.**

**Tests:** each state for reading, changing and the public page; the owner cannot reach `/admin`; the admin can always sign in and switch it back on.
