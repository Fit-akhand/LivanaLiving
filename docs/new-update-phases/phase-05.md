# PHASE 5: Expenses: who paid, bill, and tap to see the breakdown

1. **Who paid**
   - UPI, bank transfer, card: always one fixed name, set in Rent rules → "Name for online payments". Nobody types it, and it is never in code.
   - Cash: must choose who spent it: owner, manager or employee of that property. A manager's cash goes down only for what **they** spent, whoever entered it.
   - Old entries show "Not written". Do not guess them. Add a filter by who paid.
2. **Transaction number** for online payments and a **photo or PDF of the bill** (private file). A missing bill or number never stops saving. From ₹500, an expense without a bill is marked "No bill" (not for salaries).
3. **Every edit is kept:** what, from, to, who, when. Entries are cancelled with a reason, never erased.
4. **Tap any expense total** (month, day, category, dashboard) → breakdown: by type → who was paid → each payment with its date. No name shows "Name not written". The same name with other capitals or spaces is one name. The parts always add up to the total.

**Tests:** an online expense gets the set name; cash without a spender is refused; editing cash to UPI changes the payer; the breakdown equals the total.
