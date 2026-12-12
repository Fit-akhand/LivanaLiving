# Prompt: what Livana Living already has

Copy everything below the line and paste it into the other project.

---

Check this app against the list below. Whatever is missing, build it in this app's own style (do not copy files from another project). Keep all screen text in English, dates as day/month/year, money in whole rupees. Work on a new git branch. Do not commit, push or deploy unless I ask. Use only the local test database and made-up data.

**1. Booking and move-in**
- New booking starts with two choices: Quick add (one page: name, mobile, bed, date, rent, deposit, token) and Full details (4 steps: person with ID/photos/agreement details, room and date with agreement period, amounts and token, then check and complete). Mobile-first: no cards, flat sections, Back/Next bar at the bottom.
- Token is taken off the first month's rent; extra goes to the deposit.
- Move-in takes many months at once: the first month is paid first, the rest is saved as advance rent with the same UTR (up to 12 months). Only the owner or a manager who can verify payments may take advance rent. Check before saving; a non-cash advance needs a transaction number. If saving the advance fails after move-in, the move-in stays and the response carries `advanceNote`.
- Half the security now, the rest later: "Full security agreed" field, "Still to receive" shown.
- Add resident from the room map (existing resident): bills from the chosen month to this month, paid amount shared over the months, extra saved as advance rent (UPI needs the UTR), optional agreement.

**2. Rent and money**
- Rent cycle "1 to 7" or "15 to 20"; agreement end follows the cycle.
- Pay many months with one amount (`collect-many`), shown as shares per month.
- One UTR can be reused by the same resident, never by another (checked over payments, advances, deposits and booking receipts).
- UTR summary screen. Discount on a bill needs a note and never goes below what is paid. Pay a bill from the security deposit.
- Advance rent: take, use for rent automatically, return, cancel.
- Change a resident's rent or due day without touching bills that already have money.
- Money goes straight to the company account: no gateway, no commission.

**3. Move-out and security**
- Notice with a reason; short notice forfeits the security; a manager can waive it.
- Resident asks to adjust security against rent; owner/manager approves or declines.
- Settlement shows rent adjusted, forfeited and refundable.

**4. Agreements**
- Agreements ending list with reminders. Resident asks to extend; renewal asks only "how many months?" and builds terms from the old agreement. Sign on screen with date and time.

**5. People and access**
- Roles: owner, manager, staff, resident. Manager and staff permissions per property.
- Invite, and invite again (old password stops working). Everyone can change their own photo and name; email and phone editable in Profile.
- Resident phone change moves their sign-in to the new number.
- Guest passes seen only by manager, staff and resident, not the owner.
- Support view (look-only) of manager, staff and resident screens, with a log.

**6. Owner tools**
- Expenses: who spent, where, by category, with day-by-day and summary views.
- Change log (owner only): who changed what, for residents, rooms, rent and security settlements.
- Reports, price list with "Ask for price" when none is given, price changes never alter existing rent without confirmation.
- Notifications and WhatsApp/SMS/e-mail templates (console mode in testing).

**7. App feel**
- Install tip with a "Download app" button. Camera button opens fast and shrinks photos. Wrong sign-in gives a plain message and never locks anyone out.
- Demo guest organisation: guests can work but never change settings or send real messages.

**8. Speed**
- Fonts load without blocking, logos are small WebP, pages load on demand.
