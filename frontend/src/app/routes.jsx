import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AccountantLayout, AuthLayout, DashboardLayout, TenantLayout } from '../layouts/AppLayouts'
import { ProtectedRoute, PublicOnly, RoleRoute, StaffAppGate, AppGate, OnlyFor } from './guards'
import { PERMISSIONS, ROLES } from '../config/permissions'
import { Button, Card } from '../components/ui'
import { Link } from 'react-router-dom'

// Each screen is fetched when it is first opened, so the first load is small and fast.
const lazyPage = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })))

const ReservationStatusPage = lazyPage(() => import('../pages/public/ReservationStatusPage'), 'ReservationStatusPage')
const PrivacyPage = lazyPage(() => import('../pages/public/LegalPages'), 'PrivacyPage')
const TermsPage = lazyPage(() => import('../pages/public/LegalPages'), 'TermsPage')
const DeletionRequestsPage = lazyPage(() => import('../pages/settings/DeletionRequestsPage'), 'DeletionRequestsPage')
const PaymentSettingsPage = lazyPage(() => import('../pages/finance/PaymentSettingsPage'), 'PaymentSettingsPage')
const RemindersPage = lazyPage(() => import('../pages/finance/RemindersPage'), 'RemindersPage')
const RoomThingsPage = lazyPage(() => import('../pages/people/RoomListPage'), 'RoomThingsPage')
const ImportPage = lazyPage(() => import('../pages/people/ImportPage'), 'ImportPage')
const PricingPage = lazyPage(() => import('../pages/pricing/PricingPage'), 'PricingPage')
const AcceptTenantPage = lazyPage(() => import('../pages/auth/AuthPages'), 'AcceptTenantPage')
const ActivateManagerPage = lazyPage(() => import('../pages/auth/AuthPages'), 'ActivateManagerPage')
const ActivateStaffPage = lazyPage(() => import('../pages/auth/AuthPages'), 'ActivateStaffPage')
const ForgotPasswordPage = lazyPage(() => import('../pages/auth/AuthPages'), 'ForgotPasswordPage')
const LoginPage = lazyPage(() => import('../pages/auth/AuthPages'), 'LoginPage')
const ResetPasswordPage = lazyPage(() => import('../pages/auth/AuthPages'), 'ResetPasswordPage')
const SetupOwnerPage = lazyPage(() => import('../pages/auth/AuthPages'), 'SetupOwnerPage')
const VerifyOwnerPage = lazyPage(() => import('../pages/auth/AuthPages'), 'VerifyOwnerPage')
const TenantDashboardPage = lazyPage(() => import('../pages/tenant/TenantDashboard'), 'TenantDashboardPage')
const DashboardPage = lazyPage(() => import('../pages/dashboard/DashboardPage'), 'DashboardPage')
const OrganizationPage = lazyPage(() => import('../pages/properties/PropertyPages'), 'OrganizationPage')
const ProfilePage = lazyPage(() => import('../pages/properties/PropertyPages'), 'ProfilePage')
const PropertyFormPage = lazyPage(() => import('../pages/properties/PropertyPages'), 'PropertyFormPage')
const PropertyDetailPage = lazyPage(() => import('../pages/properties/PropertyCards'), 'PropertyDetailPage')
const PropertyListPage = lazyPage(() => import('../pages/properties/PropertyCards'), 'PropertyListPage')
const BedDetailPage = lazyPage(() => import('../pages/inventory/InventoryPages'), 'BedDetailPage')
const BedFormPage = lazyPage(() => import('../pages/inventory/InventoryPages'), 'BedFormPage')
const RoomDetailPage = lazyPage(() => import('../pages/inventory/InventoryPages'), 'RoomDetailPage')
const RoomFormPage = lazyPage(() => import('../pages/inventory/InventoryPages'), 'RoomFormPage')
const RoomListPage = lazyPage(() => import('../pages/inventory/InventoryPages'), 'RoomListPage')
const AllocationCreatePage = lazyPage(() => import('../pages/people/TenantPages'), 'AllocationCreatePage')
const AllocationDetailPage = lazyPage(() => import('../pages/people/TenantPages'), 'AllocationDetailPage')
const AllocationListPage = lazyPage(() => import('../pages/people/TenantPages'), 'AllocationListPage')
const TenantDetailPage = lazyPage(() => import('../pages/people/TenantPages'), 'TenantDetailPage')
const TenantFormPage = lazyPage(() => import('../pages/people/TenantPages'), 'TenantFormPage')
const TenantListPage = lazyPage(() => import('../pages/people/TenantPages'), 'TenantListPage')
const ExpenseDetailPage = lazyPage(() => import('../pages/finance/ExpensePages'), 'ExpenseDetailPage')
const ExpenseFormPage = lazyPage(() => import('../pages/finance/ExpensePages'), 'ExpenseFormPage')
const ExpenseListPage = lazyPage(() => import('../pages/finance/ExpensePages'), 'ExpenseListPage')
const AdvancePage = lazyPage(() => import('../pages/finance/AdvancePage'), 'AdvancePage')
const PaymentDetailPage = lazyPage(() => import('../pages/finance/FinancePages'), 'PaymentDetailPage')
const PaymentListPage = lazyPage(() => import('../pages/finance/FinancePages'), 'PaymentListPage')
const RentDueDetailPage = lazyPage(() => import('../pages/finance/FinancePages'), 'RentDueDetailPage')
const RentPage = lazyPage(() => import('../pages/finance/FinancePages'), 'RentPage')
const RentPlanCreatePage = lazyPage(() => import('../pages/finance/FinancePages'), 'RentPlanCreatePage')
const AnnouncementDetailPage = lazyPage(() => import('../pages/ops/OpsPages'), 'AnnouncementDetailPage')
const AnnouncementFormPage = lazyPage(() => import('../pages/ops/OpsPages'), 'AnnouncementFormPage')
const AnnouncementListPage = lazyPage(() => import('../pages/ops/OpsPages'), 'AnnouncementListPage')
const ComplaintDetailPage = lazyPage(() => import('../pages/ops/ComplaintPages'), 'ComplaintDetailPage')
const ComplaintFormPage = lazyPage(() => import('../pages/ops/OpsPages'), 'ComplaintFormPage')
const ComplaintListPage = lazyPage(() => import('../pages/ops/ComplaintPages'), 'ComplaintListPage')
const NotificationDetailPage = lazyPage(() => import('../pages/ops/OpsPages'), 'NotificationDetailPage')
const NotificationPage = lazyPage(() => import('../pages/ops/OpsPages'), 'NotificationPage')
const ManagerDetailPage = lazyPage(() => import('../pages/team/TeamPages'), 'ManagerDetailPage')
const ManagerInvitePage = lazyPage(() => import('../pages/team/TeamPages'), 'ManagerInvitePage')
const ManagerListPage = lazyPage(() => import('../pages/team/TeamPages'), 'ManagerListPage')
const StaffDetailPage = lazyPage(() => import('../pages/team/TeamPages'), 'StaffDetailPage')
const StaffFormPage = lazyPage(() => import('../pages/team/TeamPages'), 'StaffFormPage')
const StaffListPage = lazyPage(() => import('../pages/team/TeamPages'), 'StaffListPage')
const BookingDetailPage = lazyPage(() => import('../pages/bookings/BookingPages'), 'BookingDetailPage')
const BookingFormPage = lazyPage(() => import('../pages/bookings/BookingPages'), 'BookingFormPage')
const BookingListPage = lazyPage(() => import('../pages/bookings/BookingPages'), 'BookingListPage')
const MoveInPage = lazyPage(() => import('../pages/bookings/MoveInPage'), 'MoveInPage')
const SignAgreementPage = lazyPage(() => import('../pages/signing/SignAgreementPage'), 'SignAgreementPage')
const AgreementsEndingPage = lazyPage(() => import('../pages/agreements/AgreementsEndingPage'), 'AgreementsEndingPage')
const OnboardingPage = lazyPage(() => import('../pages/onboarding/OnboardingPage'), 'OnboardingPage')
const ReportsPage = lazyPage(() => import('../pages/reports/ReportsPage'), 'ReportsPage')
const AttendancePage = lazyPage(() => import('../pages/employees/EmployeePages'), 'AttendancePage')
const EmployeeDetailPage = lazyPage(() => import('../pages/employees/EmployeePages'), 'EmployeeDetailPage')
const EmployeeFormPage = lazyPage(() => import('../pages/employees/EmployeePages'), 'EmployeeFormPage')
const EmployeeListPage = lazyPage(() => import('../pages/employees/EmployeePages'), 'EmployeeListPage')
const PayrollPage = lazyPage(() => import('../pages/employees/PayrollPages'), 'PayrollPage')
const AccountsHomePage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsHomePage')
const AccountsExpensesPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsExpensesPage')
const AccountsCashPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsCashPage')
const AdminPage = lazyPage(() => import('../pages/admin/AdminPage'), 'AdminPage')
const AccountsBankPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsBankPage')
const AccountsMonthsPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsMonthsPage')
const AccountsQuestionsPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsQuestionsPage')
const AccountsCheckPage = lazyPage(() => import('../pages/accounts/AccountsPages'), 'AccountsCheckPage')
const AccountQuestionsPage = lazyPage(() => import('../pages/accounts/AccountQuestions'), 'AccountQuestionsPage')
const ActivateAccountantPage = lazyPage(() => import('../pages/auth/AuthPages'), 'ActivateAccountantPage')
const CashPage = lazyPage(() => import('../pages/finance/CashPage'), 'CashPage')
const EndOfDayPage = lazyPage(() => import('../pages/finance/EndOfDayPage'), 'EndOfDayPage')
const SalaryAdvancesPage = lazyPage(() => import('../pages/employees/SalaryAdvancesPage'), 'SalaryAdvancesPage')
const PayslipPage = lazyPage(() => import('../pages/employees/PayrollPages'), 'PayslipPage')
const ReconcilePage = lazyPage(() => import('../pages/finance/ReconcilePage'), 'ReconcilePage')
const ReceiptPage = lazyPage(() => import('../pages/finance/ReceiptPage'), 'ReceiptPage')
const ChangeLogPage = lazyPage(() => import('../pages/settings/ChangeLogPage'), 'ChangeLogPage')
const RentRulesPage = lazyPage(() => import('../pages/settings/RentRulesPage'), 'RentRulesPage')
const DepositListPage = lazyPage(() => import('../pages/people/DepositPages'), 'DepositListPage')
const SettlementPage = lazyPage(() => import('../pages/people/DepositPages'), 'SettlementPage')
const NotificationSettingsPage = lazyPage(() => import('../pages/settings/NotificationSettingsPage'), 'NotificationSettingsPage')
const TenantAnnouncementsPage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantAnnouncementsPage')
const TenantComplaintsPage = lazyPage(() => import('../pages/ops/ComplaintPages'), 'TenantComplaintsPage')
const TenantNotificationsPage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantNotificationsPage')
const TenantPaymentsPage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantPaymentsPage')
const TenantProfilePage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantProfilePage')
const TenantRentPage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantRentPage')
const TenantStayPage = lazyPage(() => import('../pages/tenant/TenantPages'), 'TenantStayPage')
const GuestApprovePage = lazyPage(() => import('../pages/public/GuestPages'), 'GuestApprovePage')
const PassPage = lazyPage(() => import('../pages/public/GuestPages'), 'PassPage')
const VisitRequestPage = lazyPage(() => import('../pages/public/GuestPages'), 'VisitRequestPage')
const GatePage = lazyPage(() => import('../pages/guests/GatePage'), 'GatePage')
const ResidentGuestsPage = lazyPage(() => import('../pages/guests/ResidentGuestsPage'), 'ResidentGuestsPage')
const FoodMenuPage = lazyPage(() => import('../pages/food/FoodMenuPage'), 'FoodMenuPage')
const ResidentFoodPage = lazyPage(() => import('../pages/food/ResidentFoodPage'), 'ResidentFoodPage')
const EnquiryPage = lazyPage(() => import('../pages/leads/EnquiryPage'), 'EnquiryPage')
const ListingPage = lazyPage(() => import('../pages/leads/ListingPage'), 'ListingPage')
const StayDetailPage = lazyPage(() => import('../pages/public/StaysPages'), 'StayDetailPage')
const StaysPage = lazyPage(() => import('../pages/public/StaysPages'), 'StaysPage')
const IdCheckDonePage = lazyPage(() => import('../pages/public/IdCheckDonePage'), 'IdCheckDonePage')
const LinkDocumentPage = lazyPage(() => import('../pages/kyc/ResidentDocs'), 'LinkDocumentPage')
const LinkDocumentsPage = lazyPage(() => import('../pages/kyc/ResidentDocs'), 'LinkDocumentsPage')
const MyDocumentPage = lazyPage(() => import('../pages/kyc/ResidentDocs'), 'MyDocumentPage')
const MyDocumentsPage = lazyPage(() => import('../pages/kyc/ResidentDocs'), 'MyDocumentsPage')
const DocumentDetailPage = lazyPage(() => import('../pages/kyc/DocumentPages'), 'DocumentDetailPage')
const DocumentListPage = lazyPage(() => import('../pages/kyc/DocumentPages'), 'DocumentListPage')
const TemplatePage = lazyPage(() => import('../pages/kyc/DocumentPages'), 'TemplatePage')

function RouteLoading() {
  return <div className="grid min-h-[40vh] place-items-center" role="status" aria-label="Loading"><span className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" /></div>
}

function NotFound() {
  return (
    <div className="min-h-screen bg-transparent px-4 py-8 sm:px-6">
      <div className="flex min-h-[70vh] items-center justify-center">
        <Card className="w-full max-w-lg border border-line bg-card p-8 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-soft">
            <span
              className="text-2xl font-bold text-brand"
              aria-hidden="true"
            >
              404
            </span>
          </div>

          <h1 className="mt-6 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            We couldn’t find that resource.
          </h1>

          <p className="mt-3 text-sm leading-6 text-ink-600">
            The page you’re looking for may have been moved or may no longer
            be available.
          </p>

          <Link to="/dashboard">
            <Button className="mt-7 bg-brand text-white hover:bg-brand-dark">
              Go home
            </Button>
          </Link>
        </Card>
      </div>
    </div>
  )
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoading />}>
    <Routes>
      <Route element={<AuthLayout />}>
        <Route element={<PublicOnly />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup-owner" element={<SetupOwnerPage />} />
          <Route path="/verify-owner" element={<VerifyOwnerPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
        <Route path="/tenant/accept-invitation" element={<AcceptTenantPage />} />
        <Route path="/manager/activate/:token" element={<ActivateManagerPage />} />
        <Route path="/accountant/activate/:token" element={<ActivateAccountantPage />} />
        <Route path="/staff/activate/:token" element={<ActivateStaffPage />} />
      </Route>

      {/* Opened from a link or QR code, without signing in */}
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/visit/:code" element={<VisitRequestPage />} />
      <Route path="/pass/:token" element={<PassPage />} />
      <Route path="/guest/:token" element={<GuestApprovePage />} />
      <Route path="/r/:token" element={<LinkDocumentsPage />} />
      <Route path="/r/:token/doc/:docId" element={<LinkDocumentPage />} />
      <Route path="/stays/:orgSlug" element={<StaysPage />} />
      <Route path="/id-check/done" element={<IdCheckDonePage />} />
      <Route path="/stays/:orgSlug/:slug" element={<StayDetailPage />} />
      <Route path="/reservation/:token" element={<ReservationStatusPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<StaffAppGate />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/organization" element={<OrganizationPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER]} />}>
              <Route path="/notification-settings" element={<NotificationSettingsPage />} />
              <Route path="/rent-rules" element={<RentRulesPage />} />
              <Route path="/change-log" element={<ChangeLogPage />} />
              <Route path="/deletion-requests" element={<DeletionRequestsPage />} />
              <Route path="/document-templates" element={<TemplatePage />} />
              <Route path="/public-page" element={<ListingPage />} />
              <Route path="/prices" element={<PricingPage />} />
              <Route path="/accounts-check" element={<AccountsCheckPage />} />
              <Route path="/deposits" element={<DepositListPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/tenants/new" element={<TenantFormPage mode="create" />} />
            </Route>
            <Route element={<RoleRoute permission={PERMISSIONS.MANAGE_PAYROLL} />}>
              <Route path="/employees/new" element={<EmployeeFormPage mode="create" />} />
              <Route path="/salary-advances" element={<SalaryAdvancesPage />} />
              <Route path="/payroll" element={<PayrollPage />} />
              <Route path="/payroll/:id" element={<PayslipPage />} />
            </Route>
            <Route element={<RoleRoute permission={[PERMISSIONS.MANAGE_STAFF, PERMISSIONS.MANAGE_PAYROLL]} />}>
              <Route path="/employees/:id/edit" element={<EmployeeFormPage mode="edit" />} />
            </Route>
            <Route element={<RoleRoute permission={PERMISSIONS.VERIFY_PAYMENTS} />}>
              <Route path="/reconcile" element={<ReconcilePage />} />
            </Route>
            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_PAYMENTS} />}>
              <Route path="/receipts/:paymentId" element={<ReceiptPage />} />
            </Route>
            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_STAFF} />}>
              <Route path="/employees" element={<EmployeeListPage />} />
              <Route path="/employees/:id" element={<EmployeeDetailPage />} />
              <Route path="/attendance" element={<AttendancePage />} />
            </Route>
            <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} />}>
              <Route path="/cash" element={<CashPage />} />
              <Route path="/end-of-day" element={<EndOfDayPage />} />
            </Route>
            <Route path="/account-questions" element={<AccountQuestionsPage />} />
            <Route path="/notifications" element={<NotificationPage />} />
            <Route path="/notifications/:notificationId" element={<NotificationDetailPage />} />

            <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} />}>
              <Route path="/properties" element={<PropertyListPage />} />
              <Route path="/properties/new" element={<PropertyFormPage mode="create" />} />
              <Route path="/properties/:propertyId" element={<PropertyDetailPage />} />
              <Route path="/properties/:propertyId/edit" element={<PropertyFormPage mode="edit" />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_ROOMS} />}>
              <Route path="/rooms" element={<RoomListPage />} />
              <Route path="/rooms/new" element={<RoomFormPage mode="create" />} />
              <Route path="/rooms/:roomId" element={<RoomDetailPage />} />
              <Route path="/rooms/:roomId/edit" element={<RoomFormPage mode="edit" />} />
              <Route path="/beds" element={<Navigate to="/rooms" replace />} />
              <Route path="/beds/new" element={<BedFormPage />} />
              <Route path="/beds/:bedId" element={<BedDetailPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_TENANTS} />}>
              <Route path="/tenants" element={<TenantListPage />} />
              <Route path="/tenants/:tenantId" element={<TenantDetailPage />} />
              <Route path="/tenants/:tenantId/edit" element={<TenantFormPage mode="edit" />} />
              <Route path="/tenants/:tenantId/settlement" element={<SettlementPage />} />
              <Route path="/tenants/:tenantId/room-list/:kind" element={<RoomThingsPage />} />
              <Route path="/tenants/:tenantId/onboarding" element={<OnboardingPage />} />
              <Route path="/tenants/:tenantId/sign" element={<SignAgreementPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_TENANTS} />}>
              <Route path="/documents" element={<DocumentListPage />} />
              <Route path="/agreements-ending" element={<AgreementsEndingPage />} />
              <Route path="/documents/:id" element={<DocumentDetailPage />} />
            </Route>

            {/* Guest passes are handled by managers and staff, not the owner. */}
            <Route element={<RoleRoute roles={[ROLES.PROPERTY_MANAGER, ROLES.STAFF]} permission={PERMISSIONS.VIEW_TENANTS} />}>
              <Route path="/visitors" element={<GatePage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.MANAGE_FOOD_MENU} />}>
              <Route path="/food-menu" element={<FoodMenuPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_ALLOCATIONS} />}>
              <Route path="/allocations" element={<AllocationListPage />} />
              <Route path="/allocations/new" element={<AllocationCreatePage />} />
              <Route path="/allocations/:allocationId" element={<AllocationDetailPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_BOOKINGS} />}>
              <Route path="/enquiries" element={<EnquiryPage />} />
              <Route path="/bookings" element={<BookingListPage />} />
              <Route path="/bookings/new" element={<BookingFormPage />} />
              <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
              <Route path="/bookings/:bookingId/move-in" element={<MoveInPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_DUES} />}>
              <Route path="/rent" element={<RentPage />} />
              <Route path="/rent/plans/new" element={<RentPlanCreatePage />} />
              <Route path="/rent/reminders" element={<RemindersPage />} />
              <Route path="/rent/:rentDueId" element={<RentDueDetailPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_PAYMENTS} />}>
              <Route path="/payments" element={<PaymentListPage />} />
              <Route path="/payments/:paymentId" element={<PaymentDetailPage />} />
            </Route>

            {/* Rent paid early is taken by the owner and managers only. */}
            <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} permission={PERMISSIONS.VIEW_PAYMENTS} />}>
              <Route path="/advances" element={<AdvancePage />} />
            </Route>

            <Route path="/payment-settings" element={<PaymentSettingsPage />} />

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_EXPENSES} />}>
              <Route path="/expenses" element={<ExpenseListPage />} />
              <Route path="/expenses/new" element={<ExpenseFormPage />} />
              <Route path="/expenses/:expenseId" element={<ExpenseDetailPage />} />
              <Route path="/expenses/:expenseId/edit" element={<ExpenseFormPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_COMPLAINTS} />}>
              <Route path="/complaints" element={<ComplaintListPage />} />
              <Route path="/complaints/new" element={<ComplaintFormPage />} />
              <Route path="/complaints/:complaintId" element={<ComplaintDetailPage />} />
            </Route>

            <Route path="/announcements" element={<AnnouncementListPage />} />
            <Route path="/announcements/new" element={<AnnouncementFormPage />} />
            <Route path="/announcements/:announcementId" element={<AnnouncementDetailPage />} />

            <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER]} />}>
              <Route path="/managers" element={<ManagerListPage />} />
              <Route path="/managers/new" element={<ManagerInvitePage />} />
              <Route path="/managers/:id" element={<ManagerDetailPage />} />
            </Route>

            <Route element={<RoleRoute permission={PERMISSIONS.VIEW_STAFF} />}>
              {/* Staff sign-ins are no longer used: old links go to Employees. */}
              <Route path="/staff" element={<Navigate to="/employees" replace />} />
              <Route path="/staff/*" element={<Navigate to="/employees" replace />} />
            </Route>

            <Route path="/reports" element={<ReportsPage />} />
          </Route>
        </Route>

        <Route element={<AppGate role={ROLES.TENANT} />}>
          <Route element={<TenantLayout />}>
            <Route path="/tenant" element={<TenantDashboardPage />} />
            <Route path="/tenant/stay" element={<TenantStayPage />} />
            <Route path="/tenant/rent" element={<TenantRentPage />} />
            <Route path="/tenant/guests" element={<ResidentGuestsPage />} />
            <Route path="/tenant/food" element={<ResidentFoodPage />} />
            <Route path="/tenant/documents" element={<MyDocumentsPage />} />
            <Route path="/tenant/documents/:docId" element={<MyDocumentPage />} />
            <Route path="/tenant/payments" element={<TenantPaymentsPage />} />
            <Route path="/tenant/receipts/:paymentId" element={<ReceiptPage />} />
            <Route path="/tenant/complaints" element={<TenantComplaintsPage />} />
            <Route path="/tenant/complaints/:complaintId" element={<ComplaintDetailPage />} />
            <Route path="/tenant/announcements" element={<TenantAnnouncementsPage />} />
            <Route path="/tenant/notifications" element={<TenantNotificationsPage />} />
            <Route path="/tenant/profile" element={<TenantProfilePage />} />
          </Route>
        </Route>

        <Route element={<AppGate role={ROLES.ACCOUNTANT} />}>
          <Route element={<AccountantLayout />}>
            <Route path="/accounts" element={<AccountsHomePage />} />
            <Route path="/accounts/expenses" element={<AccountsExpensesPage />} />
            <Route path="/accounts/cash" element={<AccountsCashPage />} />
            <Route path="/accounts/bank" element={<AccountsBankPage />} />
            <Route path="/accounts/months" element={<AccountsMonthsPage />} />
            <Route path="/accounts/questions" element={<AccountsQuestionsPage />} />
            <Route path="/accounts/notifications" element={<NotificationPage />} />
            <Route path="/accounts/notifications/:notificationId" element={<NotificationDetailPage />} />
            <Route path="/accounts/profile" element={<ProfilePage />} />
          </Route>
        </Route>
      </Route>

      {/* The admin only; for everyone else this page does not exist. */}
      <Route path="/admin" element={<OnlyFor role={ROLES.PLATFORM_ADMIN} other={<NotFound />}><AdminPage /></OnlyFor>} />

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
  )
}
