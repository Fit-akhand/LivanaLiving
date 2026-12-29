# PHASE 6: Employees, advances and salary entries

## 6.1 Employee details
- Edit page: photo, address, date of birth, family contact, ID type and **last 4 digits only**, joining date, notes.
- Documents: Aadhaar front, Aadhaar back, PAN, police verification, other. A new one replaces the old of the same kind; at most 15; private files.
- **Salary may be empty = "Not confirmed".** Payroll leaves that person out and says so.
- "Mark attendance" also keeps personal details and documents, without seeing pay. "Add employees, pay salaries & advances" also sees and changes pay.

## 6.2 Managers are employees too
Each manager appears in Employees by itself, **once**, as "Manager", linked to their sign-in. Shown at every property they look after; the salary is kept at one property, so it is never counted twice. For managers who are already there, write a script that can run twice safely, with a dry run that changes nothing. Ask me before running it on live data.

## 6.3 Advances page (`/advances`)
- Give advance: employee, amount, date, method, reason and **which month it is of**. It is saved at once as a Salary expense.
- It is taken back from that month's salary, and what is left goes to the next month. Show given, taken back and still to take back, with a month filter. Remove only when nothing was taken back (this cancels its expense too).

## 6.4 Salary in Expenses
- A Salary entry must name the **employee** and the **month** it is for. A month that has not begun is refused: that is an advance.
- **The list shows only people working now**, with "Add new employee" beside it. The last choice, **"Someone who left the job…"**, opens those who left, with the salary still to pay, and "Add someone who left".
- If that salary is already waiting in Payroll, say so and link to it, so it is not paid twice.

## 6.5 Mark as left
Ask for the last working day and "Salary still to pay (₹)". The amount goes down as salary entries are saved for them, and comes back if an entry is cancelled.

**Tests:** a salary without employee or month is refused; a manager with two properties has one record; a manager without the salary right receives no salary figure; advance + salary = earned.
