# PHASE 1: Ready for more residents

1. **Rent and Payments load 50 at a time**, with "Load more". Search and totals still cover everything. A resident's request reads only their own bills.
2. **Error codes.** Every server failure gets a 6-letter code (no 0/O or 1/I): "Something went wrong. Code ABC234." Save code, role, address of the request and a cleaned message for 30 days. Remove phone numbers, e-mails, quoted values and private links from it. The owner sees the list in Change log → "Problems in the app".
3. **A database failure must not sign people out.** It shows an error and lets them try again.
4. **Health check:** `GET /api/health` really asks the database; 503 when there is no answer in 5 seconds.
5. **Privacy and Terms pages** (`/privacy`, `/terms`), linked on the sign-in page. Show me the wording before it goes live.
6. **Account deletion.** A resident asks in Profile and can take it back. The owner answers in Setup → "Deletion requests".
   - Approve only after the resident has moved out. It ends the sign-in and removes phone, e-mail, password and picture. ID papers go only if the owner ticks it.
   - Rent, receipts and signed agreements stay, because they are the accounts. Declining needs a reason, and the resident is told.
7. Update packages with known security holes (axios at least 1.23.0). GitHub runs the backend tests with a database on every push.

**Tests:** totals are right with more than 50 rows; the saved error has no phone number in it; two answers to one deletion request, only one counts; deletion refused while still living there.
