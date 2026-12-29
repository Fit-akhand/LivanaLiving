# PHASE 2: Security still to come, and money saved only once

## 2.1 Security still to come
- Taking security can be **₹0 received now** with the full amount agreed. What is left is "Security still to come".
- **Pending = rent + security still to come**, from one shared function, on the dashboard, Rent page, Collect rent, resident card and property card. The numbers must agree everywhere. Residents who left are not counted.
- When a resident has several bills, the security is shown with one bill only, so it is never counted twice.
- It can be collected from the Deposit tab, the Rent page and Collect rent. Someone who owes only security is also in these lists.

## 2.2 One payment is saved once
- Payment forms send an `Idempotency-Key` header (8 to 80 letters, digits, - or _), the same on every retry. A retry after a network drop returns the payment already saved. The same key with a different payment gives 409: "A different payment was already saved from this form. Reload the page and check it." Unique index on the key, only where it exists.
- Saved **all together or not at all** (transaction), and only once when pressed twice: settlement, rent from security, discount, security collected, online payment.
- **One bed = one person:** two unique partial indexes on active stays, one for the bed and one for the resident. If two people save at the same moment, one wins and the other gets a clear 409.

**Tests:** the same payment 5 times at once gives one; two people on one bed gives one stay; a settlement pressed twice settles once; if a step fails halfway, nothing is saved.
