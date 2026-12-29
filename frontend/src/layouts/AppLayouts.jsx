import { BrandLockup, FullLogo } from '../components/brand/Logo'
import { BRAND } from '../config/brand'
import { ViewOnlyBar } from '../components/ui/AppMode'
import { DemoBanner } from '../components/ui/DemoBanner'
import { SupportBar } from '../components/support/SupportBar'
import { GlobalSearch } from '../components/ui/GlobalSearch'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { useThemeStore } from '../store/themeStore'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'

import {
  BarChart3,
  Bell,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  Headphones,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  MessageSquareWarning,
  PhoneCall,
  Plus,
  Receipt,
  Search,
  Settings2,
  UserCheck,
  UserCog,
  UserRound,
  Users,
  UtensilsCrossed,
  WalletCards,
} from 'lucide-react'

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useAuthStore } from '../store/authStore'
import { usePropertyStore } from '../store/propertyStore'
import { ACCOUNTANT_NAV, NAV_GROUPS, TENANT_NAV } from '../config/navigation'
import { canAccessNavItem } from '../config/authz'
import { ROLES } from '../config/permissions'
import {
  notificationApi,
  propertyApi,
  dashboardApi,
  residentApi,
} from '../services/apis'
import { initials } from '../utils/format'
import { useMyPicture } from '../components/profile/useMyPicture'
import { ContactsModal } from '../components/tenant/ContactsModal'
import { asArray, asNumber } from '../utils/collections'
import { Button } from '../components/ui'
import { Modal } from '../components/modals/Modal'
import { ActionTiles } from '../components/dashboard/parts'
import { useSheetBack } from '../utils/sheetBack'
import { InstallTip } from '../components/ui/InstallTip'
import { can } from '../config/authz'
import { PERMISSIONS } from '../config/permissions'
import { ErrorBoundary } from '../app/ErrorBoundary'
import { todayIndia } from '../utils/dates'

const LazyCollectRent = lazy(() =>
  import('../components/money/CollectRent').then((m) => ({ default: m.CollectRent }))
)

/* =========================================================
   BRAND
========================================================= */

/* =========================================================
   NAVIGATION
========================================================= */

function navClass(active) {
  return [
    'group relative flex items-center gap-3',
    'min-h-11 rounded-xl px-3',
    'text-[13px] font-semibold',
    'transition-all duration-150 ease-out active:scale-[0.98]',
    active
      ? [
          // Soft royal-blue gradient tint paired with a slim logo-gold bar on its left edge.
          'bg-gradient-to-r from-brand-soft via-brand-soft/75 to-transparent text-brand',
          'before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-gold',
        ].join(' ')
      : [
          'text-ink-600',
          'hover:bg-ink-50',
          'hover:text-ink-950',
        ].join(' '),
  ].join(' ')
}

function NavIcon({ item }) {
  const label = String(item.label || '').toLowerCase()

  const props = {
    size: 17,
    strokeWidth: 1.9,
    'aria-hidden': true,
  }

  if (label.includes('dashboard')) return <LayoutDashboard {...props} />
  if (label.includes('guest')) return <UserCheck {...props} />
  if (label.includes('public')) return <Globe {...props} />
  if (label.includes('enquir')) return <PhoneCall {...props} />
  if (label.includes('food')) return <UtensilsCrossed {...props} />
  if (label.includes('price')) return <IndianRupee {...props} />

  if (
    label === 'properties' ||
    label.includes('property')
  ) {
    return <Building2 {...props} />
  }

  if (label.includes('rooms')) return <BedDouble {...props} />
  if (label.includes('beds')) return <BedDouble {...props} />
  if (label.includes('tenant')) return <Users {...props} />
  if (label.includes('manager')) return <UserCog {...props} />
  if (label.includes('staff')) return <Users {...props} />
  if (label.includes('allocation')) return <ClipboardList {...props} />
  if (label.includes('booking')) return <CalendarDays {...props} />
  if (label.includes('rent')) return <CircleDollarSign {...props} />
  if (label.includes('payment')) return <CreditCard {...props} />
  if (label.includes('expense')) return <Receipt {...props} />
  if (label.includes('complaint')) {
    return <MessageSquareWarning {...props} />
  }
  if (label.includes('announcement')) return <Megaphone {...props} />
  if (label.includes('notification')) return <Bell {...props} />
  if (label.includes('document')) return <FileText {...props} />
  if (label.includes('agreement')) return <FileText {...props} />
  if (label.includes('report')) return <BarChart3 {...props} />
  if (label.includes('food')) return <UtensilsCrossed {...props} />
  if (label.includes('setting')) return <Settings2 {...props} />
  if (label.includes('profile')) return <UserRound {...props} />
  if (label.includes('question')) return <MessageCircleQuestion {...props} />
  if (label.includes('cash')) return <WalletCards {...props} />
  if (label.includes('finance')) return <WalletCards {...props} />

  return <ClipboardList {...props} />
}

/* =========================================================
   NOTIFICATIONS
========================================================= */

const HEADER_BUTTON = 'grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-ink-600 transition hover:bg-ink-50 hover:text-ink-950'

function NotificationButton({ to, count }) {
  const numericCount = asNumber(count)

  return (
    <Link
      to={to}
      className={[
        'relative flex h-11 w-11 items-center justify-center',
        'rounded-xl border border-line bg-card',
        'text-ink-600',
        'shadow-[0_1px_2px_rgba(0,0,0,.02)]',
        'transition-all duration-150',
        'hover:border-line hover:bg-ink-50 hover:text-ink-950',
      ].join(' ')}
      aria-label="Notifications"
    >
      <Bell size={18} strokeWidth={1.8} />

      {numericCount > 0 ? (
        <span
          className={[
            'absolute -right-1 -top-1',
            'flex min-h-5 min-w-5 items-center justify-center',
            'rounded-full border-2 border-white',
            'bg-brand px-1',
            'text-[10px] font-bold leading-none text-white',
          ].join(' ')}
        >
          {numericCount > 9 ? '9+' : numericCount}
        </span>
      ) : null}
    </Link>
  )
}

/* =========================================================
   USER AVATAR
========================================================= */

function UserAvatar({ user, dark = false }) {
  const picture = useMyPicture(user)
  if (picture) return <img src={picture} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
  return (
    <div
      className={[
        'flex h-10 w-10 shrink-0 items-center justify-center',
        'rounded-full text-xs font-bold',
        dark
          ? 'bg-gray-950 text-white'
          : 'bg-brand-soft text-brand',
      ].join(' ')}
    >
      {initials(user?.name)}
    </div>
  )
}

/* =========================================================
   PROPERTY SELECTOR
========================================================= */

function PropertySelector({
  properties,
  currentPropertyId,
  setCurrentPropertyId,
  loading,
  error,
  onRetry,
}) {
  return (
    <div className="px-4 pb-3">
      <div className="mb-1.5 flex items-center justify-between">
        <label
          htmlFor="current-property"
          className="text-[10px] font-bold uppercase tracking-[0.18em] text-ink-400"
        >
          Workspace
        </label>

        {properties.length > 1 ? (
          <span className="text-[10px] font-medium text-ink-400">
            {properties.length} properties
          </span>
        ) : null}
      </div>

      <div className="relative">
        <Building2
          size={15}
          strokeWidth={1.8}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400"
        />

        <select
          id="current-property"
          value={currentPropertyId}
          onChange={(e) => setCurrentPropertyId(e.target.value)}
          disabled={loading}
          aria-label="Current property"
          className={[
            'h-11 w-full appearance-none',
            'rounded-xl border border-line',
            'bg-ink-50',
            'pl-10 pr-9',
            'text-sm font-semibold text-ink-950',
            'outline-none',
            'transition-all duration-150',
            'hover:border-line hover:bg-card',
            'focus:border-brand',
            'focus:bg-card',
            'focus:ring-4 focus:ring-brand/10',
            'disabled:cursor-not-allowed disabled:opacity-50',
          ].join(' ')}
        >
          <option value="">All properties</option>

          {properties.map((property) => (
            <option
              key={property._id || property.id}
              value={property._id || property.id}
            >
              {property.name}
            </option>
          ))}
        </select>

        <ChevronDown
          size={15}
          strokeWidth={1.8}
          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-400"
        />
      </div>

      {error ? (
        <p className="mt-2 text-xs leading-5 text-red-600">
          Unable to load properties.{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={onRetry}
          >
            Retry
          </button>
        </p>
      ) : null}
    </div>
  )
}

/* =========================================================
   SIDEBAR
========================================================= */

const FOLDED_KEY = 'livana-nav-open'
const readOpen = () => {
  try {
    return JSON.parse(localStorage.getItem(FOLDED_KEY)) || {}
  } catch {
    return {}
  }
}

function NavGroup({ group, children }) {
  const { pathname } = useLocation()
  const here = group.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  // The everyday groups and Reports start open; the rest open when asked or when you are inside them.
  const [chosen, setChosen] = useState(() => readOpen()[group.id])
  const open = chosen ?? (here || ['overview', 'money', 'front', 'people', 'records'].includes(group.id))
  const toggle = () => {
    setChosen(!open)
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify({ ...readOpen(), [group.id]: !open }))
    } catch {
      /* storage unavailable */
    }
  }
  if (group.id === 'overview') return <div className="mb-3 space-y-0.5">{children}</div>

  return (
    <div className="mt-1 border-t border-line pt-1 pb-1">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-500 hover:text-ink-950">
        {group.label}
        <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open ? <div className="space-y-0.5">{children}</div> : null}
    </div>
  )
}

// Whom a resident can ring, always within reach.
function SupportCard() {
  const home = useQuery({ queryKey: ['resident-home'], queryFn: residentApi.dashboard })
  const [open, setOpen] = useState(false)
  const contacts = home.data?.contacts || (home.data?.contact ? [home.data.contact] : [])
  if (!contacts.length) return null
  const first = contacts[0]
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mx-4 mb-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-brand/20 bg-brand-soft p-3 text-left">
        <Headphones size={26} className="shrink-0 text-brand" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-xs text-ink-600">{contacts.length > 1 ? `Support · ${contacts.length} managers` : `Support · ${first.role}`}</span>
          <span className="block truncate text-sm font-bold text-ink-950">Call manager</span>
        </span>
      </button>
      <ContactsModal open={open} onClose={() => setOpen(false)} contacts={contacts} />
    </>
  )
}

/* =========================================================
   BOTTOM BAR (phones)
========================================================= */

// Frosted bar at the bottom of a phone. The page you are on sits in a soft pill with a top indicator bar.
// Owners, managers and staff get a "+" in the middle for the things done every day.
function useBodyScrollLock(locked) {
  useEffect(() => {
    if (!locked) return undefined
    const html = document.documentElement
    const body = document.body
    const prevHtmlOverflow = html.style.overflow
    const prevBodyOverflow = body.style.overflow
    const prevOverscroll = html.style.overscrollBehavior
    html.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    body.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prevHtmlOverflow
      html.style.overscrollBehavior = prevOverscroll
      body.style.overflow = prevBodyOverflow
    }
  }, [locked])
}

function useScrolled(threshold = 8) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [threshold])
  return scrolled
}

// How far down each visited page was, so that Back returns to the same place in a list.
const places = new Map()

function PageView({ children }) {
  const { pathname, key } = useLocation()
  const type = useNavigationType()
  const shown = useRef(null)
  useEffect(() => {
    const keep = () => { if (shown.current === key && !document.querySelector('[role="dialog"]')) places.set(key, window.scrollY) }
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [key])
  useEffect(() => {
    const target = type === 'POP' ? places.get(key) || 0 : 0
    window.scrollTo({ top: target, behavior: 'auto' })
    if (!target) { shown.current = key; return undefined }
    // The list may still be loading: try again until the page is long enough, or the person scrolls.
    shown.current = null
    const stop = () => { clearInterval(timer); shown.current = key }
    const until = Date.now() + 3000
    const timer = setInterval(() => {
      window.scrollTo({ top: target, behavior: 'auto' })
      if (Math.abs(window.scrollY - target) < 2 || Date.now() > until) stop()
    }, 60)
    for (const event of ['wheel', 'touchstart', 'keydown']) window.addEventListener(event, stop, { once: true, passive: true })
    return () => { clearInterval(timer); for (const event of ['wheel', 'touchstart', 'keydown']) window.removeEventListener(event, stop) }
  // Only when another page opens: a filter in the address must not move the page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  return (
    <div key={pathname} className="page-enter">
      {children}
    </div>
  )
}

function BottomBar({ items, counts = {}, menuOpen = false, onMore, onQuick }) {
  const cell = 'relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-all duration-150 active:scale-90'
  const link = ({ to, label, Icon }) => {
    const count = asNumber(counts[to])
    return (
      <NavLink
        key={to}
        to={to}
        end={to === '/tenant' || to === '/accounts' || to === '/dashboard'}
        className={({ isActive }) => `${cell} ${isActive ? 'text-brand' : 'text-ink-500 hover:text-ink-900'}`}
      >
        {({ isActive }) => (
          <>
            {isActive ? (
              <span className="absolute top-0 h-[2.5px] w-7 rounded-b-full bg-gold" aria-hidden="true" />
            ) : null}
            <span className={`relative grid h-7 w-12 place-items-center rounded-full transition-all duration-200 ${isActive ? 'bg-brand-soft text-brand' : ''}`}>
              <Icon size={20} strokeWidth={isActive ? 2.2 : 1.85} aria-hidden="true" />
              {count > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--color-card)]">
                  {count > 9 ? '9+' : count}
                </span>
              ) : null}
            </span>
            <span className="leading-none">{label}</span>
          </>
        )}
      </NavLink>
    )
  }
  const left = onQuick ? items.slice(0, 2) : items
  const right = onQuick ? items.slice(2, 3) : []
  return (
    <nav
      aria-label="Quick menu"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line/85 bg-card/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_26px_-12px_rgba(15,23,42,.18)] backdrop-blur-2xl lg:hidden"
    >
      {left.map(link)}
      {onQuick ? (
        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={onQuick}
            aria-label="Quick actions"
            className="-mt-5 grid h-13 w-13 place-items-center rounded-full border border-[#e5c976]/60 bg-brand-gradient text-white shadow-[0_8px_24px_rgba(58,98,216,.48)] ring-4 ring-[var(--color-paper)] transition duration-150 hover:brightness-110 active:scale-90"
          >
            <Plus size={25} strokeWidth={2.3} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {right.map(link)}
      <button
        type="button"
        onClick={onMore}
        aria-expanded={menuOpen}
        className={`${cell} ${menuOpen ? 'text-brand' : 'text-ink-500 hover:text-ink-900'}`}
      >
        <span className={`grid h-7 w-12 place-items-center rounded-full transition ${menuOpen ? 'bg-brand-soft text-brand' : ''}`}>
          <Menu size={20} strokeWidth={1.85} aria-hidden="true" />
        </span>
        <span className="leading-none">More</span>
      </button>
    </nav>
  )
}

// What the "+" offers, among the things this person may do.
function QuickSheet({ open, onClose, onCollect, onSearch, user }) {
  if (!open) return null
  const may = (permission) => can(user, permission)
  const items = [
    may(PERMISSIONS.COLLECT_RENT) && { label: 'Collect rent', icon: IndianRupee, tone: 'green', onClick: () => { onClose(); onCollect() } },
    may(PERMISSIONS.VERIFY_PAYMENTS) && { label: 'Verify payments', icon: CreditCard, tone: 'orange', to: '/payments' },
    may(PERMISSIONS.ADD_EXPENSES) && { label: 'Record expense', icon: Receipt, tone: 'purple', to: '/expenses/new' },
    may(PERMISSIONS.MANAGE_BOOKINGS) && { label: 'New booking', icon: CalendarDays, tone: 'brand', to: '/bookings/new' },
    may(PERMISSIONS.VIEW_COMPLAINTS) && { label: 'New complaint', icon: MessageSquareWarning, tone: 'red', to: '/complaints/new' },
    (may(PERMISSIONS.VIEW_DUES) || may(PERMISSIONS.VIEW_PAYMENTS)) && { label: 'Rent and dues', icon: CircleDollarSign, tone: 'blue', to: may(PERMISSIONS.VIEW_DUES) ? '/rent' : '/payments' },
    may(PERMISSIONS.VIEW_ROOMS) && { label: 'Room map', icon: BedDouble, tone: 'teal', to: '/rooms' },
    may(PERMISSIONS.MANAGE_BOOKINGS) && { label: 'Enquiries', icon: PhoneCall, tone: 'teal', to: '/enquiries' },
    { label: 'Search', icon: Search, tone: 'brand', onClick: () => { onClose(); onSearch() } },
  ].filter(Boolean)
  return <Modal open title="Quick actions" onClose={onClose}><ActionTiles items={items} onPick={onClose} /></Modal>
}

// The everyday places used most on mobile, among those this person may open.
const STAFF_TABS = [
  { to: '/dashboard', label: 'Home', Icon: LayoutDashboard },
  { to: '/rooms', label: 'Rooms', Icon: BedDouble },
  { to: '/tenants', label: 'Residents', Icon: Users },
  { to: '/bookings', label: 'Bookings', Icon: CalendarDays },
  { to: '/payments', label: 'Payments', Icon: CreditCard },
  { to: '/complaints', label: 'Issues', Icon: MessageSquareWarning },
]
const TENANT_TABS = [
  { to: '/tenant', label: 'Home', Icon: LayoutDashboard },
  { to: '/tenant/payments', label: 'Pay', Icon: CreditCard },
  { to: '/tenant/food', label: 'Food', Icon: UtensilsCrossed },
  { to: '/tenant/complaints', label: 'Help', Icon: MessageSquareWarning },
]

const ACCOUNTANT_TABS = [
  { to: '/accounts', label: 'Home', Icon: LayoutDashboard },
  { to: '/accounts/expenses', label: 'Expenses', Icon: Receipt },
  { to: '/accounts/cash', label: 'Cash', Icon: WalletCards },
  { to: '/accounts/questions', label: 'Questions', Icon: MessageCircleQuestion },
]

function Sidebar({
  user,
  groups,
  properties,
  currentPropertyId,
  setCurrentPropertyId,
  propertiesLoading,
  propertiesError,
  onRetryProperties,
  logout,
  navigate,
  onNavigate,
  simple = null,
  counts = {},
}) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-card">
      {/* Brand */}
      <div className="flex h-[72px] shrink-0 items-center border-b border-line px-5">
        <Link to="/" aria-label={`${BRAND.name} home`} className="min-w-0"><BrandLockup /></Link>
      </div>

      {!simple ? (
        <div className="border-b border-line pt-3">
          <PropertySelector
            properties={properties}
            currentPropertyId={currentPropertyId}
            setCurrentPropertyId={setCurrentPropertyId}
            loading={propertiesLoading}
            error={propertiesError}
            onRetry={onRetryProperties}
          />
        </div>
      ) : null}

      {/* Navigation */}
      <nav
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 [-webkit-overflow-scrolling:touch]"
        aria-label={simple ? `${simple.role} navigation` : 'Main navigation'}
      >
        {!simple ? (
          groups.map((group) => (
            <NavGroup key={group.id} group={group}>
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      navClass(isActive)
                    }
                    onClick={onNavigate}
                  >
                    {({ isActive }) => (
                      <>
                        <NavIcon item={item} />

                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>

                        {counts[item.to] ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${isActive ? 'bg-brand text-white' : 'bg-brand-soft text-brand'}`} aria-label={`${counts[item.to]} waiting`}>{counts[item.to]}</span> : null}

                      </>
                    )}
                  </NavLink>
                ))}
            </NavGroup>
          ))
        ) : (
          <>
            <div className="space-y-1">
              {simple.nav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === simple.home}
                  className={({ isActive }) =>
                    navClass(isActive)
                  }
                  onClick={onNavigate}
                >
                  {({ isActive }) => (
                    <>
                      <NavIcon item={item} />

                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>

                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </>
        )}
      </nav>

      {simple?.contacts ? <SupportCard onNavigate={onNavigate} /> : null}

      {/* One row for everyone: picture, name and role (a link to the profile), and a sign-out button. */}
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-1.5">
          <Link to={simple ? `${simple.home}/profile` : '/profile'} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 transition hover:bg-ink-50" aria-label="Open your profile">
            <UserAvatar user={user} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-ink-950">{user?.name}</span>
              <span className="block truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-500">{simple ? simple.role : String(user?.role || '').replaceAll('_', ' ')}</span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-600 transition hover:bg-ink-50 hover:text-ink-950"
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
          >
            <LogOut size={18} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </div>
  )
}

/* =========================================================
   DASHBOARD LAYOUT
========================================================= */

export function DashboardLayout() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const navigate = useNavigate()
  const location = useLocation()

  const [open, setOpen] = useState(false)
  const [quick, setQuick] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [searching, setSearching] = useState(false)
  const scrolled = useScrolled()
  useBodyScrollLock(open)
  useSheetBack(open, () => setOpen(false))

  const currentPropertyId = usePropertyStore(
    (s) => s.currentPropertyId
  )

  const setCurrentPropertyId = usePropertyStore(
    (s) => s.setCurrentPropertyId
  )

  const canListProperties = [
    ROLES.BUSINESS_OWNER,
    ROLES.LANDLORD,
    ROLES.PROPERTY_MANAGER,
  ].includes(user?.role)

  const propertiesQuery = useQuery({
    queryKey: ['properties'],
    queryFn: propertyApi.list,
    enabled: canListProperties,
  })

  const dashboardPropsQuery = useQuery({
    queryKey: ['dashboard', 'overview', ''],
    queryFn: () => dashboardApi.overview({}),
    enabled: user?.role === ROLES.STAFF,
  })

  const properties = useMemo(() => {
    if (canListProperties) {
      return asArray(propertiesQuery.data, 'properties')
    }

    return asArray(
      dashboardPropsQuery.data?.properties?.items
    )
  }, [
    canListProperties,
    propertiesQuery.data,
    dashboardPropsQuery.data,
  ])

  useEffect(() => {
    if (!properties.length) return

    const exists = properties.some(
      (property) =>
        (property._id || property.id) === currentPropertyId
    )

    if (!exists) {
      setCurrentPropertyId('')
    }
  }, [
    properties,
    currentPropertyId,
    setCurrentPropertyId,
  ])

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: notificationApi.unreadCount,
    refetchInterval: 60000,
  })

  // Small numbers beside menu items where something is waiting.
  const waitingQuery = useQuery({
    queryKey: ['dashboard', 'home', '', todayIndia().slice(0, 7)],
    queryFn: () => dashboardApi.home({ month: todayIndia().slice(0, 7) }),
    staleTime: 60000,
    retry: false,
  })
  const waiting = waitingQuery.data
  const counts = {
    '/payments': waiting?.collection?.waiting.count,
    '/complaints': waiting?.complaints?.open,
    '/enquiries': waiting?.bookings?.newEnquiries,
    '/bookings': waiting?.bookings?.open,
    '/agreements-ending': waiting?.agreements ? waiting.agreements.ended + waiting.agreements.thisMonth : 0,
  }

  const groups = NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        canAccessNavItem(user, item)
      ),
    }))
    .filter((group) => group.items.length)

  const crumbs = location.pathname
    .split('/')
    .filter(Boolean)
    .map((part, index, array) => ({
      label: part.replaceAll('-', ' '),
      to: '/' + array.slice(0, index + 1).join('/'),
    }))

  return (
    <div className="min-h-screen bg-transparent">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-card glass-strong lg:block">
        <Sidebar
          counts={counts}
          user={user}
          groups={groups}
          properties={properties}
          currentPropertyId={currentPropertyId}
          setCurrentPropertyId={setCurrentPropertyId}
          propertiesLoading={
            canListProperties
              ? propertiesQuery.isLoading
              : dashboardPropsQuery.isLoading
          }
          propertiesError={
            canListProperties
              ? propertiesQuery.isError
              : false
          }
          onRetryProperties={() =>
            propertiesQuery.refetch()
          }
          logout={logout}
          navigate={navigate}
        />
      </aside>

      {/* Mobile sidebar */}
      {open ? (
        <div className="fixed inset-0 z-50 overscroll-none lg:hidden">
          <button
            type="button"
            className="backdrop-in absolute inset-0 touch-none bg-gray-950/45 backdrop-blur-[3px]"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />

          <div className="drawer-in relative h-[100dvh] w-[285px] border-r border-line bg-card shadow-2xl">
            <Sidebar
              counts={counts}
              user={user}
              groups={groups}
              properties={properties}
              currentPropertyId={currentPropertyId}
              setCurrentPropertyId={setCurrentPropertyId}
              propertiesLoading={
                canListProperties
                  ? propertiesQuery.isLoading
                  : dashboardPropsQuery.isLoading
              }
              propertiesError={
                canListProperties
                  ? propertiesQuery.isError
                  : false
              }
              onRetryProperties={() =>
                propertiesQuery.refetch()
              }
              logout={logout}
              navigate={navigate}
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <DemoBanner />
        <ViewOnlyBar />
        <SupportBar />
        {/* Header */}
        <header className={`sticky top-0 z-20 border-b backdrop-blur-xl transition-all duration-200 ${scrolled ? 'border-line bg-card/95 shadow-[0_8px_24px_-12px_rgba(15,23,42,.2)]' : 'border-line/70 bg-card/80'}`}>
          <div className="flex h-14 items-center gap-3 px-4 sm:h-[72px] sm:px-6 lg:px-8">
            <Link to="/dashboard" className="flex min-h-11 min-w-0 items-center lg:hidden" aria-label={`${BRAND.name} home`}><BrandLockup small tagline={false} /></Link>

            {/* Search */}
            <GlobalSearch />

            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <button type="button" onClick={() => setSearching(true)} aria-label="Search" className={`${HEADER_BUTTON} md:hidden`}><Search size={19} strokeWidth={1.8} /></button>
              {can(user, PERMISSIONS.COLLECT_RENT) ? <div className="hidden md:block"><Button onClick={() => setCollecting(true)}><IndianRupee size={16} aria-hidden="true" /> Collect rent</Button></div> : null}
              <ThemeToggle />
              <NotificationButton
                to="/notifications"
                count={unreadQuery.data}
              />
            </div>
          </div>
        </header>

        {/* Main content */}
        <main className="px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
          <nav
            className={`mb-4 hidden items-center gap-2 overflow-x-auto whitespace-nowrap text-xs ${location.pathname === '/dashboard' ? '' : 'sm:flex'}`}
            aria-label="Breadcrumb"
          >
            <Link
              to="/dashboard"
              className="font-medium text-ink-400 transition hover:text-ink-800"
            >
              Home
            </Link>

            {crumbs.map((crumb, index) => (
              <span
                key={crumb.to}
                className="flex items-center gap-2"
              >
                <span className="text-gray-300">/</span>

                <Link
                  to={crumb.to}
                  className={[
                    'capitalize transition',
                    index === crumbs.length - 1
                      ? 'font-semibold text-ink-800'
                      : 'text-ink-400 hover:text-ink-800',
                  ].join(' ')}
                >
                  {crumb.label}
                </Link>
              </span>
            ))}
          </nav>

          <ErrorBoundary>
            <PageView>
              <Outlet />
            </PageView>
          </ErrorBoundary>
        </main>
      </div>

      <BottomBar
        items={STAFF_TABS.filter((tab) => groups.some((g) => g.items.some((item) => item.to === tab.to))).slice(0, 3)}
        counts={counts}
        menuOpen={open}
        onMore={() => setOpen(true)}
        onQuick={() => setQuick(true)}
      />
      <QuickSheet open={quick} onClose={() => setQuick(false)} onCollect={() => setCollecting(true)} onSearch={() => setSearching(true)} user={user} />
      {searching ? <Modal open title="Search" onClose={() => setSearching(false)}><GlobalSearch inSheet onDone={() => setSearching(false)} /></Modal> : null}
      {collecting ? (
        <Suspense fallback={null}>
          <LazyCollectRent open={collecting} onClose={() => setCollecting(false)} />
        </Suspense>
      ) : null}
    </div>
  )
}

/* =========================================================
   RESIDENT AND ACCOUNTANT LAYOUT
========================================================= */

export const TenantLayout = () => <SimpleLayout simple={RESIDENT_APP} tabs={TENANT_TABS} />
export const AccountantLayout = () => <SimpleLayout simple={ACCOUNTANT_APP} tabs={ACCOUNTANT_TABS} />

const RESIDENT_APP = { home: '/tenant', nav: TENANT_NAV, role: 'Resident', contacts: true }
const ACCOUNTANT_APP = { home: '/accounts', nav: ACCOUNTANT_NAV, role: 'Accountant' }

function SimpleLayout({ simple, tabs }) {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const scrolled = useScrolled()
  useBodyScrollLock(open)
  useSheetBack(open, () => setOpen(false))

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: notificationApi.unreadCount,
    refetchInterval: 60000,
  })

  return (
    <div className="min-h-screen bg-transparent">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-card glass-strong lg:block">
        <Sidebar
          user={user}
          groups={[]}
          properties={[]}
          currentPropertyId=""
          setCurrentPropertyId={() => {}}
          propertiesLoading={false}
          propertiesError={false}
          onRetryProperties={() => {}}
          logout={logout}
          navigate={navigate}
          simple={simple}
        />
      </aside>

      {/* Mobile sidebar */}
      {open ? (
        <div className="fixed inset-0 z-50 overscroll-none lg:hidden">
          <button
            type="button"
            className="backdrop-in absolute inset-0 touch-none bg-gray-950/45 backdrop-blur-[3px]"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />

          <div className="drawer-in relative h-[100dvh] w-[285px] border-r border-line bg-card shadow-2xl">
            <Sidebar
              user={user}
              groups={[]}
              properties={[]}
              currentPropertyId=""
              setCurrentPropertyId={() => {}}
              propertiesLoading={false}
              propertiesError={false}
              onRetryProperties={() => {}}
              logout={logout}
              navigate={navigate}
              simple={simple}
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <DemoBanner />
        <ViewOnlyBar />
        <SupportBar />
        {/* Header */}
        <header className={`sticky top-0 z-20 border-b backdrop-blur-xl transition-all duration-200 ${scrolled ? 'border-line bg-card/95 shadow-[0_8px_24px_-12px_rgba(15,23,42,.2)]' : 'border-line/70 bg-card/80'}`}>
          <div className="flex h-14 items-center gap-3 px-4 sm:h-[72px] sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Link to={simple.home} className="flex min-h-11 min-w-0 items-center lg:hidden" aria-label={`${BRAND.name} home`}><BrandLockup small tagline={false} /></Link>
            </div>

            <div className="ml-auto flex items-center gap-2.5 sm:gap-3">
              <ThemeToggle />
              <NotificationButton to={`${simple.home}/notifications`} count={unreadQuery.data} />
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
          <ErrorBoundary>
            <PageView>
              <Outlet />
            </PageView>
          </ErrorBoundary>
        </main>
      </div>

      <BottomBar items={tabs} menuOpen={open} onMore={() => setOpen(true)} />
    </div>
  )
}

/* =========================================================
   AUTH LAYOUT
========================================================= */

export function AuthLayout() {
  const taglineParts = BRAND.tagline.split(',')
  const firstHalf = taglineParts[0]
  const secondHalf = taglineParts.slice(1).join(',')

  return (
    <div className="relative flex min-h-[100dvh] flex-col justify-center overflow-x-hidden bg-[linear-gradient(180deg,#162a6e_0px,#2240a3_135px,#3d5ec7_215px,#8ba3e8_280px,#dae3fa_335px,#f4f6fc_385px,#f8f8fc_440px)] dark:bg-[linear-gradient(180deg,#182e78_0px,#142664_155px,#0e1b47_260px,#0a122c_345px,#090e1e_420px)] lg:grid lg:min-h-screen lg:grid-cols-[1.05fr_1fr] lg:bg-none dark:lg:bg-none">
      {/* Decorative calligraphic gold arcs & warm champagne glow on mobile (echoing the Livana logo rings) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[370px] overflow-hidden lg:hidden" aria-hidden="true">
        <div className="absolute -right-20 -top-20 h-60 w-60 rounded-full border border-[#e5c976]/30" />
        <div className="absolute -right-14 -top-24 h-60 w-60 rounded-full border border-dashed border-[#e5c976]/20" />
        <div className="absolute -left-24 top-6 h-52 w-52 rounded-full border border-[#e5c976]/22" />
        <div className="absolute left-1/2 top-4 h-36 w-56 -translate-x-1/2 rounded-full bg-[#d4af53]/20 blur-3xl" />
        <div className="absolute left-[14%] top-14 h-1.5 w-1.5 rotate-45 bg-[#ebd084]/70" />
        <div className="absolute right-[16%] top-24 h-1.5 w-1.5 rotate-45 bg-[#ebd084]/60" />
      </div>

      {/* Brand panel (desktop): deep royal blue with fine gold rings and architectural depth. */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#2d4ec0] via-[#1b357f] to-[#0a1438] lg:flex lg:flex-col lg:items-center lg:justify-between lg:px-12 lg:py-12 xl:px-16">
        <div className="pointer-events-none absolute -right-48 -top-48 h-[560px] w-[560px] rounded-full border border-[#d9bc6a]/30" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-36 -top-60 h-[560px] w-[560px] rounded-full border border-dashed border-[#d9bc6a]/20" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-64 -left-52 h-[640px] w-[640px] rounded-full border border-[#d9bc6a]/25" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-52 -left-64 h-[640px] w-[640px] rounded-full border border-white/10" aria-hidden="true" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#d4af53]/12 blur-3xl" aria-hidden="true" />

        <div className="relative z-10 flex w-full items-center justify-between text-xs font-semibold uppercase tracking-[0.2em] text-[#d7defa]/85">
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rotate-45 bg-[#e5c976]" aria-hidden="true" />
            {BRAND.name}
          </span>
          <span className="rounded-full border border-[#d9bc6a]/45 bg-[#d9bc6a]/10 px-3 py-1 text-[10px] tracking-[0.18em] text-[#f0d890]">
            Property OS
          </span>
        </div>

        <div className="relative z-10 flex max-w-lg flex-col items-center text-center">
          <div className="relative">
            <div className="pointer-events-none absolute -inset-3 rounded-full border border-dashed border-[#e5c976]/40" aria-hidden="true" />
            <div className="settle relative grid h-56 w-56 place-items-center rounded-full bg-white p-3 shadow-[0_30px_70px_-20px_rgba(0,0,0,.55)] ring-4 ring-[#d9bc6a]/45 xl:h-68 xl:w-68">
              <FullLogo onPaper className="h-full w-full" />
            </div>
          </div>
          <h2 className="settle settle-2 mt-10 font-display text-4xl font-semibold leading-tight text-white xl:text-5xl">
            {secondHalf ? (
              <>
                {firstHalf},<span className="text-[#f2da94]">{secondHalf}</span>
              </>
            ) : BRAND.tagline}
          </h2>
          <div className="settle settle-2 mt-6 flex items-center gap-2.5" aria-hidden="true">
            <span className="h-px w-14 bg-gradient-to-r from-transparent to-[#e5c976]" />
            <span className="h-1 w-1 rotate-45 bg-[#e5c976]/80" />
            <span className="h-2 w-2 rotate-45 border border-[#e5c976] bg-[#d4af53]/30" />
            <span className="h-1 w-1 rotate-45 bg-[#e5c976]/80" />
            <span className="h-px w-14 bg-gradient-to-l from-transparent to-[#e5c976]" />
          </div>
          <p className="settle settle-3 mt-6 max-w-md rounded-full border border-[#e5c976]/25 bg-white/[0.06] px-5 py-1.5 text-sm font-medium text-[#eef2ff] backdrop-blur-sm">
            {BRAND.audience}
          </p>
        </div>

        <p className="relative z-10 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#e5c976]/85">{BRAND.company}</p>
      </section>

      {/* Mobile top brand header: double gold crest halo + gold-accented headline + ornamental flourish */}
      <ThemeToggle className="fixed right-4 top-[max(0.85rem,env(safe-area-inset-top))] z-20 !border-[#e5c976]/40 !bg-navy-950/30 !bg-none !text-[#f5dfa0] shadow-sm backdrop-blur-md hover:!bg-navy-950/45 lg:hidden" />

      <header className="relative z-10 px-6 pb-2 pt-[max(0.9rem,env(safe-area-inset-top))] text-center text-white lg:hidden">
        <div className="relative mx-auto h-[68px] w-[68px]">
          <div className="pointer-events-none absolute -inset-2 rounded-full border border-dashed border-[#ebd084]/45" aria-hidden="true" />
          <div className="settle relative grid h-full w-full place-items-center rounded-full bg-white p-1 shadow-[0_14px_32px_-8px_rgba(8,15,40,.6)] ring-2 ring-[#e5c976]/80">
            <FullLogo onPaper className="h-full w-full" />
          </div>
        </div>
        <p className="settle settle-2 mx-auto mt-3 max-w-[335px] font-display text-[23.5px] font-semibold leading-[1.2] tracking-[-0.01em] text-white drop-shadow-[0_1px_8px_rgba(10,18,48,0.3)]">
          {secondHalf ? (
            <>
              {firstHalf},<span className="text-[#f5dfa0]">{secondHalf}</span>
            </>
          ) : BRAND.tagline}
        </p>
        <div className="mt-2 flex items-center justify-center gap-2" aria-hidden="true">
          <span className="h-px w-9 bg-gradient-to-r from-transparent to-[#ebd084]" />
          <span className="h-1 w-1 rotate-45 bg-[#ebd084]" />
          <span className="h-2 w-2 rotate-45 border border-[#ebd084] bg-[#d4af53]/35" />
          <span className="h-1 w-1 rotate-45 bg-[#ebd084]" />
          <span className="h-px w-9 bg-gradient-to-l from-transparent to-[#ebd084]" />
        </div>
        <p className="mx-auto mt-2 inline-block max-w-[300px] rounded-full border border-[#ebd084]/30 bg-navy-950/20 px-3.5 py-1 text-[11.5px] font-medium leading-tight text-[#f8f3e3] backdrop-blur-sm">
          {BRAND.audience}
        </p>
      </header>

      {/* Sign-in & onboarding forms: tight, cohesive gap below mobile header; split pane on desktop */}
      <main className="relative z-10 flex flex-col items-center px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-8 lg:min-h-screen lg:justify-center lg:bg-paper lg:px-12 lg:py-12">
        <ThemeToggle className="absolute right-6 top-6 hidden lg:grid" />
        <div className="relative w-full max-w-[400px] lg:max-w-[440px]">
          <div className="settle settle-2">
            <Outlet />
          </div>
          <InstallTip className="mt-3.5" />
        </div>
      </main>
    </div>
  )
}
