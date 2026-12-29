# PHASE 8: Accountant sign-in and checks

**Rule:** the accountant checks, counts and asks. They can **never** change an amount, a payment or an expense, and never see residents' ID papers, agreements or settings.

## 8.1 The sign-in
- The owner adds an accountant (name, mobile, e-mail optional, properties). A private link (3 days, works once) lets them set a password. New link, change properties, switch off (signs out at once). Only an unused invitation can be removed.
- The server has a short list of what an accountant may open (their own accounts pages, notifications, profile). **Everything else is closed by default**, also screens added later.
- A start date for checks is a server setting (`ACCOUNTS_FROM`). Ask me for Livana's date. Older entries can be looked at, not checked.

## 8.2 Accounts home
Month picker and tiles: Expenses, Checked, Questions waiting, Cash with managers, Bank lines left. "To look at": maybe entered twice, no bill (from ₹500), no transaction number (online), payer not written, changed after check.

## 8.3 Checking expenses
- List with filters: left to check, checked, with a question, flagged. Open the bill. Mark one or many "This is right"; take it back.
- If amount, method, date, category, type, payer or state changes later, the check falls away: "Changed after check". A bill or number added later does not undo it.
- "Maybe entered twice" = same property, day, category and amount.

## 8.4 Counting cash
Once a week and on the last day of the month for each manager: type what was counted, the app shows the difference. It is only written down; the cash book does not change. If it does not match, the manager and the owner are told.

## 8.5 Questions
The accountant asks about an expense, a bank line, a manager's cash or something else, to the person who entered it or the owner. They answer in "Account questions". The accountant or owner settles it. States: waiting, answered, settled.

The owner sees all this under "Accounts check".

**Tests:** the accountant gets 403 on every other route; an edit removes the check; a link works only once; a switched-off accountant is out at once; other properties are not visible.
