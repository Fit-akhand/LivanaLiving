# Livana Living: client demo script

Time: about 15 minutes. Lines marked **Say** can be spoken as they are. Lines marked **Do** are what you click.

## Before the call

- [ ] Docker Desktop is open.
- [ ] The demo is running. If it is not, run these two commands in two terminal tabs, from the project folder:

```bash
npm run demo:api --prefix backend
```

```bash
npm run dev:frontend
```

- [ ] http://localhost:5183/login opens.
- [ ] Open `local-demo-logins.txt`, check the password works, then **close the file** before you share your screen.
- [ ] Share only the browser window. Turn off message pop-ups on your computer.
- [ ] Never type real bank details, UPI ID or resident data into the demo.

## 1. Opening (1 minute)

**Do:** show the sign-in page.

**Say:**
"This is the Livana Living app, with your logo and colours. It manages your properties, beds, residents and rent in one place. It has four kinds of users: owner, manager, staff and resident."

"One thing before we start: everything you see today is **made-up sample data**. The house names, people, prices and bank details are not real."

## 2. Owner: the whole business (3 minutes)

Sign in as `demo.owner@livana.test`.

**Do:** stay on **Dashboard**.

**Say:**
"This is the first screen for the owner. You see this month's collection, money still due, expenses, vacant beds and what needs your attention. Red is used only for problems, such as overdue rent."

**Do:** scroll to the charts. Then open **Rooms & Beds**.

**Say:**
"Here is every room, floor by floor. The colour of each bed shows if it is vacant, booked, occupied or under repair. You can add, change or delete properties, rooms and beds yourself."

## 3. Prices and facilities (3 minutes)

**Do:** open **Prices & facilities** and choose **Demo House One**.

**Say:**
"You set the monthly price per bed, the security deposit and the facilities, such as food, laundry and Wi-Fi. You can add your own facility. If one room costs more, you change only that room. Only the owner can change prices."

**Do:** scroll to **Residents paying a different amount**. Tick one person and press **Change rent**. Show the confirm box, then press **Cancel**.

**Say:**
"A new price never changes the rent of people already staying. You choose who moves to the new price, and you must confirm. Every change is kept in a record."

**Do:** choose **Demo House Three**.

**Say:**
"Where no price is entered, the app shows 'Ask for price'. It never makes up a number."

## 4. New booking (2 minutes)

**Do:** open **Bookings**, press **New booking**. Scroll to **Room and date**, choose Demo House One and any free bed. Scroll to **Agreed amounts**, then type a lower rent. Do not save.

**Say:**
"When you pick a bed, the price and deposit fill in by themselves. Your team can agree a different amount, and the app records who changed it."

## 5. Payments (2 minutes)

**Do:** open **Payment settings**. Do not save.

**Say:**
"Residents pay straight into your company's account by UPI or bank transfer. There is no payment gateway and no commission. Only you can change these details, and each change is recorded."

"After paying, the resident enters the transaction number. You or your manager check it against the bank and approve it. Then the receipt is created."

**Do:** open **Payments** to show payments waiting for a check. Mention **Bank matching**, which compares UPI payments with a bank statement.

**Do:** open **Advance rent** and show an entry.

**Say:**
"If a resident pays rent early, the owner or a manager records it. It shows who took the money. Coming months are paid from it by themselves, and the resident sees the balance."

**Do:** open **Expenses**, press **Summary**, and choose **This financial year**.

**Say:**
"Every expense shows who added it, who changed it and what changed. At the end, this summary shows where the money went: by property, by type, who was paid and who entered it. You can download it for Excel."

## 6. Public page (1 minute)

**Do:** open http://localhost:5183/stays/livana-demo and choose **Demo House One**.

**Say:**
"Students and working professionals can see the price, facilities and free beds, and send an enquiry. A property appears here only when you publish it."

**Do:** press **Reserve online**. Fill in a made-up name and mobile number, continue to the payment step, and type any 12 digits. Then, signed in as the owner, open **Bookings** and press **Check and approve**.

**Say:**
"A student can pay a token by UPI to reserve a bed. The bed is held only after you check that the money has reached your bank. You choose the token amount and your refund rules, and you can switch this off."

## 7. Manager and staff (1 minute)

**Do:** press **Sign out**. Sign in as `demo.priya@livana.test`.

**Say:**
"A manager sees only the properties given to them. They handle bookings, residents and payments. They cannot change prices or bank details."

**Say** (no need to sign in): "Staff get a smaller list of tasks, and you decide what each person may do."

**Say:** "Guest passes are handled by your managers and staff at the gate. Residents approve their own guests. The owner does not see this page."

## 8. Resident on a phone (3 minutes)

**Do:** switch the browser to phone size (in the Claude Browser pane: ⋮ menu, Viewport, mobile). Sign out, then sign in as `demo.resident@livana.test`.

**Say:**
"This is what your resident sees on a phone: rent due, deposit, room, price and facilities."

**Do:** tap **Pay**. Show the QR code, the **Copy** buttons and the bank details.

**Say:**
"They can scan the QR code or copy the bank details, then tell us the transaction number. They can also attach a photo of the payment if they like. It is optional, and you see it when you check the payment."

**Do:** tap **Food**. Then open **Menu** and point to **My stay**, **Complaints**, **Guests** and **Documents**.

**Say:**
"Residents can see the food menu, raise a complaint, request a guest pass, see their documents, ask to extend their agreement and give move-out notice. The food menu here is only a sample."

## 9. Closing (1 minute)

**Say:**
"The app also covers enquiries, deposits, expenses, staff attendance and salaries, announcements, agreements and reports. I would like your changes and a few details so we can set it up for your real properties."

## Be honest: what is not ready yet

| Item | Current state |
|---|---|
| Online link | The app runs only on this computer |
| WhatsApp, SMS, e-mail | Test mode: nothing is sent |
| Android and iPhone apps | Project files are ready; the apps are not built or tested |
| Agreement wording and food menu | Samples. Your own text is needed, and a lawyer should check the agreement |
| Logo | Made from a small picture; a larger file is needed |
| Prices | Sample figures only |

## Questions the client may ask

| Question | Answer |
|---|---|
| Is our data separate from other businesses? | Yes. Livana has its own database, settings and code copy. |
| Does money pass through you or a gateway? | No. It goes straight to your account. |
| Is a payment marked paid automatically? | No. Someone checks it and approves it. |
| Can managers change prices or bank details? | No. Only the owner can. |
| Can we add more properties later? | Yes, from the app. |
| Does it work on phones? | Yes, in the phone's browser. Installable apps are a later step. |
| When can we go live, and what will it cost? | "I will confirm after we finalise your details." Do not guess. |

## Ask the client

- [ ] Price and deposit for each property, and for any room that differs
- [ ] Facilities included in each property
- [ ] Is each property for boys, girls or both?
- [ ] Owner's name, e-mail and mobile number
- [ ] Company address for receipts and agreements
- [ ] Logo file (1024 × 1024 or larger, or a vector file)
- [ ] Their agreement text and house rules
- [ ] Their weekly food menu and meal times
- [ ] Names of managers and staff, and what each may do
- [ ] Website name (domain), if they have one
- [ ] Do they want WhatsApp, SMS or e-mail messages?

They should type their bank account and UPI details into the app themselves, after it is set up. Do not collect them by chat.

## After the demo

To reset the sample data (a new password is written to `local-demo-logins.txt`):

```bash
node backend/scripts/seedLocalDemo.mjs --remove
```

```bash
npm run demo:seed --prefix backend
```
