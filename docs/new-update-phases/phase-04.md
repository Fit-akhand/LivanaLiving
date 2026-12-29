# PHASE 4: Complaints, reminders, meals, room list, Excel import

## 4.1 Complaints
- **Check this first: a resident may read only their own complaints**, also when they change the address or ID by hand.
- One page per complaint with messages, photos and everything that happened.
- Time to fix: urgent 4 hours, high 24, medium 48, low 72. Then "Late by 2 days".
- After "resolved" the resident answers "Yes, it is fixed" (closes) or "No, not fixed" (opens again and is counted).
- Tabs: Open, Late, Waiting for the resident, All.

## 4.2 Rent reminders by hand
- "Send reminders" on the Rent page lists who owes, with days late. Choose up to 25 at a time.
- At most one message a day per person, counting the automatic ones. Anyone whose payment waits to be verified is left out. Show the result for each: sent, in the app only, failed. The wording stays the same as the automatic reminder.
- The daily automatic reminders go out in batches (8 at once, at most 4 minutes), and the rest are reported. Message history shows delivery, with a filter "Only not delivered".

## 4.3 Meal count
- A resident says, up to 7 days ahead and before that day begins, which meals they will not eat.
- The team sees how many eat each meal tomorrow, and who does not. Someone who has not moved in yet or has left is not counted.

## 4.4 Room list
- At move-in: Bed, Mattress, Almirah, Fan, Light, Table, Chair, Room key and own items, with count, condition, note and photo. The resident agrees or says what is wrong. After they agree it cannot be changed.
- At leaving (only after notice): the same list again, with an amount to take from the security for damage. The total goes into the settlement.

## 4.5 Residents from Excel (`/import`)
- Download a sheet that already lists the free beds, with a second page explaining each column. Fill it and choose it (Excel or CSV, up to 300 rows).
- Show every row and its mistake **before** saving. Good rows are added; bad ones are left out with the reason. The same file sent again adds nobody twice.
- Columns: Room, Bed, Name, Mobile number, Gender, Shifted on, Rent, Rent cycle, Rent due from, Security received, Full security, Security date, Security paid by. Dates are day first.

**Tests:** another resident's complaint is refused; two reminders in one day send one; today's meal cannot be changed; an agreed list cannot be changed; a used bed and a bad date are found in the sheet.
