import { PERMISSIONS, ROLES } from './permissions'

export const NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', permission: PERMISSIONS.VIEW_DASHBOARD },
      { to: '/reports', label: 'Reports', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER, ROLES.STAFF] },
    ],
  },
  {
    id: 'money',
    label: 'Daily accounts',
    items: [
      { to: '/rent', label: 'Rent', permission: PERMISSIONS.VIEW_DUES },
      { to: '/payments', label: 'Payments', permission: PERMISSIONS.VIEW_PAYMENTS },
      { to: '/advances', label: 'Advance rent', permission: PERMISSIONS.VIEW_PAYMENTS, roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/expenses', label: 'Expenses', permission: PERMISSIONS.VIEW_EXPENSES },
      { to: '/cash', label: 'Cash', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/end-of-day', label: 'End of day', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/accounts-check', label: 'Accounts check', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/account-questions', label: 'Account questions', roles: [ROLES.LANDLORD, ROLES.PROPERTY_MANAGER, ROLES.STAFF] },
      { to: '/reconcile', label: 'Bank matching', permission: PERMISSIONS.VERIFY_PAYMENTS },
      { to: '/deposits', label: 'Deposits', roles: [ROLES.BUSINESS_OWNER] },
    ],
  },
  {
    id: 'front',
    label: 'Front desk',
    items: [
      { to: '/enquiries', label: 'Enquiries', permission: PERMISSIONS.VIEW_BOOKINGS },
      { to: '/bookings', label: 'Bookings', permission: PERMISSIONS.VIEW_BOOKINGS },
      { to: '/visitors', label: 'Guest passes', permission: PERMISSIONS.VIEW_TENANTS, roles: [ROLES.PROPERTY_MANAGER, ROLES.STAFF] },
    ],
  },
  {
    id: 'people',
    label: 'People',
    items: [
      { to: '/tenants', label: 'Tenants', permission: PERMISSIONS.VIEW_TENANTS },
      { to: '/managers', label: 'Managers', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/employees', label: 'Employees', permission: PERMISSIONS.VIEW_STAFF },
      { to: '/attendance', label: 'Attendance', permission: PERMISSIONS.VIEW_STAFF },
    ],
  },
  {
    id: 'property',
    label: 'Property',
    items: [
      { to: '/properties', label: 'Properties', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/rooms', label: 'Rooms & Beds', permission: PERMISSIONS.VIEW_ROOMS },
      { to: '/allocations', label: 'Allocations', permission: PERMISSIONS.VIEW_ALLOCATIONS },
      { to: '/prices', label: 'Prices & facilities', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/public-page', label: 'Public page', roles: [ROLES.BUSINESS_OWNER] },
    ],
  },
  {
    id: 'living',
    label: 'Daily living',
    items: [
      { to: '/food-menu', label: 'Food menu', permission: PERMISSIONS.MANAGE_FOOD_MENU },
      { to: '/complaints', label: 'Complaints', permission: PERMISSIONS.VIEW_COMPLAINTS },
      { to: '/announcements', label: 'Announcements', permission: PERMISSIONS.SEND_ANNOUNCEMENT, alsoRoles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/notifications', label: 'Notifications' },
    ],
  },
  {
    id: 'records',
    label: 'Records & reports',
    items: [
      { to: '/documents', label: 'Documents', permission: PERMISSIONS.VIEW_TENANTS },
      { to: '/agreements-ending', label: 'Agreements ending', permission: PERMISSIONS.VIEW_TENANTS },
    ],
  },
  {
    id: 'setup',
    label: 'Setup',
    items: [
      { to: '/payroll', label: 'Payroll', permission: PERMISSIONS.MANAGE_PAYROLL },
      { to: '/salary-advances', label: 'Salary advances', permission: PERMISSIONS.MANAGE_PAYROLL },
      { to: '/rent-rules', label: 'Rent rules', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/change-log', label: 'Change log', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/deletion-requests', label: 'Deletion requests', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/payment-settings', label: 'Payment settings', permission: PERMISSIONS.VIEW_PAYMENT_SETTINGS, alsoRoles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/notification-settings', label: 'Reminders & alerts', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/organization', label: 'Organization', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/profile', label: 'Profile' },
    ],
  },
]

export const ACCOUNTANT_NAV = [
  { to: '/accounts', label: 'Accounts home' },
  { to: '/accounts/expenses', label: 'Expenses' },
  { to: '/accounts/cash', label: 'Cash with managers' },
  { to: '/accounts/bank', label: 'Bank statement' },
  { to: '/accounts/months', label: 'Month end' },
  { to: '/accounts/questions', label: 'Questions' },
  { to: '/accounts/notifications', label: 'Notifications' },
  { to: '/accounts/profile', label: 'Profile' },
]

export const TENANT_NAV = [
  { to: '/tenant', label: 'Dashboard' },
  { to: '/tenant/stay', label: 'My stay' },
  { to: '/tenant/rent', label: 'Rent' },
  { to: '/tenant/guests', label: 'Guests' },
  { to: '/tenant/food', label: 'Food menu' },
  { to: '/tenant/documents', label: 'Documents' },
  { to: '/tenant/payments', label: 'Payments' },
  { to: '/tenant/complaints', label: 'Complaints' },
  { to: '/tenant/announcements', label: 'Announcements' },
  { to: '/tenant/notifications', label: 'Notifications' },
  { to: '/tenant/profile', label: 'Profile' },
]
