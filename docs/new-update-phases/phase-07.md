# PHASE 7: Cash with managers and End of day

## 7.1 Cash (`/cash`)
- The owner presses "Start counting" for a manager: from which day, and how much they held then. Before that, nothing is counted.
- The cash book is worked out from what is already entered; nobody enters it twice:
  in hand = start + cash rent, security, advance and booking money they took − cash expenses they spent − cash given back to residents − cash handed to the owner.
  Rent taken from security moves no cash. Cash a resident says they paid belongs to the person who confirmed it.
- **Handover:** the manager writes amount and day → the owner presses "I received it" or "Not received" with a reason. Until confirmed it stays with the manager. The owner's own entry is confirmed at once. Not more than is in hand. The same entry within a minute is refused.
- The owner sees everyone; a manager sees only their own. Someone who left but still holds cash stays in the list.

## 7.2 End of day (`/end-of-day`)
- One page per property and day, for managers and the owner: **Collection** (cash / online / other, each entry, and payments waiting to be verified shown apart and not in the total), **Expenses**, **Bookings** (new, confirmed, cancelled, enquiries, visits), money given back, and **Cash**.
- Do not add sections for residents or daily work.
- Rent paid from advance, security or a token is not new money that day.
- Cash: when the day began + taken − spent − handed over = should be in hand. The manager counts and types it. If different, a reason is needed.
- **Close the day** (manager only) with a note. The owner is told, with any short or extra cash. Closing locks nothing: later changes show as "Changed after closing", with the difference, and the day can be closed again (the old closings are kept).
- Date arrows, not after today. With several properties: a list with "2 of 3 closed".
- **Excel** with sheets Summary, Collection, Expenses, Bookings.
- Each person sees only the parts they have rights for. Counted cash is seen only by that manager and the owner.

**Tests:** in-hand sum; two handovers at once; a waiting handover; closing with a difference and no reason refused; an expense added later shows "Changed after closing".
