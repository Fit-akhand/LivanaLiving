// Starting wording for new organisations. Owners replace it with their own text in Settings → Documents.
// Lines starting with "## " are headings; a blank line starts a new paragraph.

export const PLACEHOLDERS = {
  AGREEMENT: [
    ['agreementDate', 'Date of the agreement'],
    ['city', 'City of the property'],
    ['organizationName', 'Your business name'],
    ['ownerName', 'Owner name'],
    ['ownerPhone', 'Owner phone'],
    ['ownerAddress', 'Business address'],
    ['tenantName', 'Resident name'],
    ['relation', '"son of", "daughter of" or "child of"'],
    ['fatherName', "Resident's father / guardian"],
    ['motherName', "Resident's mother"],
    ['tenantPhone', 'Resident phone'],
    ['permanentAddress', 'Resident permanent address'],
    ['idType', 'ID type'],
    ['idLast4', 'Last 4 digits of the ID'],
    ['propertyName', 'Property name'],
    ['propertyAddress', 'Property address'],
    ['roomNumber', 'Room number'],
    ['bedNumber', 'Bed number'],
    ['roomType', 'Room sharing'],
    ['startDate', 'Start date'],
    ['endDate', 'End date'],
    ['durationMonths', 'Length in months'],
    ['monthlyRent', 'Monthly rent with words'],
    ['deposit', 'Security deposit with words'],
    ['dueDay', 'Rent due day'],
    ['lockInMonths', 'Lock-in months'],
    ['noticePeriodDays', 'Notice period days'],
    ['lateFeeRule', 'Late fee rule'],
  ],
  RESIDENT_DECLARATION: [
    ['tenantName', 'Resident name'],
    ['propertyName', 'Property name'],
    ['organizationName', 'Your business name'],
    ['dueDay', 'Rent due day'],
    ['noticePeriodDays', 'Notice period days'],
    ['lateFeeRule', 'Late fee rule'],
  ],
}

// SAMPLE WORDING. This is placeholder text so that the signing screens can be tried out. It has not been
// checked by a lawyer and is not Livana Living's agreement. The owner replaces it in Settings → Documents.
export const SAMPLE_NOTICE = 'SAMPLE WORDING. Replace it with your own text, checked by a lawyer, before anyone signs.'

export const DEFAULT_TEMPLATES = {
  AGREEMENT: {
    title: 'Sample Leave and License Agreement',
    body: `## SAMPLE LEAVE AND LICENSE AGREEMENT

${SAMPLE_NOTICE}

Made at {{city}} on {{agreementDate}} between {{ownerName}}, for {{organizationName}}, {{ownerAddress}}, phone {{ownerPhone}} (the "Licensor"), and {{tenantName}}, {{relation}} {{fatherName}} (father) and {{motherName}} (mother), permanently residing at {{permanentAddress}}, phone {{tenantPhone}}, holding {{idType}} ending {{idLast4}} (the "Resident").

## SAMPLE TERMS

1. Place. The Resident may use Bed {{bedNumber}} in Room {{roomNumber}} ({{roomType}} sharing) at {{propertyName}}, {{propertyAddress}}, to live in. This is a licence to stay and does not create a tenancy.

2. Time. The agreement runs for {{durationMonths}} months, from {{startDate}} to {{endDate}}. Both sides may agree to renew it.

3. Monthly charge. The Resident pays {{monthlyRent}} each month, in advance, by day {{dueDay}} of the month. {{lateFeeRule}}

4. Deposit. The refundable security deposit is {{deposit}}. At move-out it is returned after taking off unpaid amounts and the cost of any damage beyond ordinary use.

5. Notice. The lock-in period is {{lockInMonths}} months. Either side may end the agreement with {{noticePeriodDays}} days' written notice. A notice given in the Livana Living app counts as written notice.

6. Conduct. The Resident follows the house rules, looks after the room and its fittings, and does not let anyone else use the bed.

7. Entry. Staff may enter the room for cleaning, repairs or an emergency, giving notice where they can.

8. Details. The Resident confirms that the details and ID documents given are true, and agrees to their use for police verification where the law requires it.

9. Disputes. Courts at {{city}} have jurisdiction.

Signed electronically by both sides.`,
  },
  RESIDENT_DECLARATION: {
    title: 'Resident Form',
    body: `## SAMPLE HOUSE RULES

${SAMPLE_NOTICE}

1. Pay the monthly charge by day {{dueDay}} of each month. {{lateFeeRule}}

2. Tell us {{noticePeriodDays}} days before you move out, in the app or in writing.

3. Visitors follow the visiting hours of the property and do not stay overnight without permission.

4. Smoking, alcohol, drugs and anything unlawful are not allowed on the property.

5. Look after the furniture and fittings. You may be charged for damage.

6. Keep your belongings safe and switch off appliances when you leave the room.

## DECLARATION

I, {{tenantName}}, confirm that what I have written in this form is true and that the ID documents I have given are genuine. I will follow the house rules of {{propertyName}}. I agree that {{organizationName}} may keep my details and documents for my stay and share them for police verification where the law requires it.`,
  },
}
