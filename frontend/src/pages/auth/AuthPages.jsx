import { ArrowRight, Building2, Eye, EyeOff, Lock, Mail, UserCog, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button, Field, Input } from '../../components/ui'
import { authApi } from '../../services/authApi'
import { fieldErrors } from '../../services/apiClient'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { passwordStrength } from '../../utils/format'
import { accountantApi, managerApi, staffApi, tenantApi } from '../../services/apis'
import { homePath } from '../../config/authz'

function AuthSurface({ children }) {
  return (
    <div className="relative lg:overflow-hidden lg:rounded-[var(--ll-radius)] lg:border lg:border-line lg:bg-card lg:p-8 lg:shadow-[var(--ll-shadow)] lg:before:absolute lg:before:inset-x-0 lg:before:top-0 lg:before:h-[3px] lg:before:bg-gradient-to-r lg:before:from-brand lg:before:via-gold lg:before:to-brand">
      {children}
    </div>
  )
}

function PasswordField({ id, value, onChange, error, label = 'Password', autoComplete = 'current-password' }) {
  const [show, setShow] = useState(false)
  return (
    <Field label={label} htmlFor={id} required error={error}>
      <div className="relative">
        <Lock
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gold"
        />
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          className="h-11 rounded-2xl border-[#d4af53]/30 bg-white/95 pl-10 pr-10 shadow-[0_2px_12px_rgba(180,138,52,0.06)] backdrop-blur-sm focus:border-gold dark:border-[#e5c976]/20 dark:bg-navy-900/80"
        />
        <button
          type="button"
          className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-ink-400 transition hover:text-gold-strong"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </Field>
  )
}

const DEMO_ROLES = [
  { role: 'OWNER', label: 'Owner', hint: 'All properties & reports', Icon: Building2 },
  { role: 'MANAGER', label: 'Manager', hint: 'Daily operations', Icon: UserCog },
  { role: 'TENANT', label: 'Tenant', hint: 'Resident view', Icon: UserRound },
]

export function LoginPage() {
  const login = useAuthStore((s) => s.login)
  const loginDemo = useAuthStore((s) => s.loginDemo)
  const [demoLoading, setDemoLoading] = useState('')
  const [demoEnabled, setDemoEnabled] = useState(false)
  useEffect(() => {
    authApi.demoStatus().then((data) => setDemoEnabled(Boolean(data?.enabled))).catch(() => setDemoEnabled(false))
  }, [])
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    setErrors({})
    try {
      const user = await login({ identifier, password })
      toast.success('Welcome back.')
      navigate(homePath(user.role), { replace: true })
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function enterDemo(role) {
    setDemoLoading(role)
    setError('')
    try {
      const user = await loginDemo(role)
      toast.success('Exploring the live demo with sample data.')
      navigate(homePath(user.role), { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setDemoLoading('')
    }
  }

  return (
    <AuthSurface>
      <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.24em] text-gold-strong sm:text-[11px]">
        <span className="h-1.5 w-1.5 rotate-45 bg-gold" aria-hidden="true" />
        <span className="h-[1.5px] w-5 rounded-full bg-gradient-to-r from-gold to-transparent" aria-hidden="true" />
        Sign in
      </div>
      <h1 className="mt-1.5 font-display text-[26px] font-semibold leading-tight text-ink-950 sm:mt-2.5 sm:text-3xl">
        Welcome back
      </h1>
      <p className="mt-0.5 text-[13px] text-ink-600 sm:mt-1 sm:text-sm">Use your email or phone and password to continue.</p>
      <form className="mt-4 grid gap-3 sm:mt-6 sm:gap-4" onSubmit={onSubmit}>
        <Field label="Email or phone" htmlFor="identifier" required error={errors.identifier}>
          <div className="relative">
            <Mail
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gold"
            />
            <Input
              id="identifier"
              placeholder="you@example.com or 10-digit mobile"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              className="h-11 rounded-2xl border-[#d4af53]/30 bg-white/95 pl-10 shadow-[0_2px_12px_rgba(180,138,52,0.06)] backdrop-blur-sm focus:border-gold dark:border-[#e5c976]/20 dark:bg-navy-900/80"
            />
          </div>
        </Field>
        <PasswordField id="password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <p className="text-[11.5px] leading-snug text-ink-500 sm:text-xs">Stays signed in while active (re-auth after 2 idle days).</p>
        {error ? (
          <div className="rounded-xl border border-danger/25 bg-danger-bg px-3.5 py-2 text-sm text-danger">
            {error}
          </div>
        ) : null}
        <Button
          type="submit"
          loading={loading}
          size="lg"
          className="mt-0.5 w-full rounded-2xl border border-[#e5c976]/45 bg-gradient-to-r from-[#2341a6] via-[#3459cc] to-[#2341a6] font-semibold tracking-[0.01em] shadow-[0_10px_24px_-6px_rgba(35,65,166,0.48),inset_0_1px_0_rgba(245,223,160,0.38)]"
        >
          <span>Continue</span>
          <ArrowRight size={16} className="text-[#f5dfa0]" aria-hidden="true" />
        </Button>
      </form>
      <div className="mt-4 flex items-center justify-between text-[13.5px] text-ink-600 sm:mt-6 sm:text-sm">
        <Link to="/forgot-password" className="font-medium underline-offset-4 transition hover:text-brand hover:underline">
          Forgot password?
        </Link>
        <Link to="/setup-owner" className="inline-flex items-center gap-1 font-semibold text-gold-strong underline-offset-4 transition hover:text-brand hover:underline">
          First-time setup <span aria-hidden="true">→</span>
        </Link>
      </div>
      <p className="mt-2 flex justify-center gap-6 text-sm text-ink-600">
        <Link to="/privacy" className="inline-flex min-h-11 items-center hover:text-brand hover:underline">Privacy</Link>
        <Link to="/terms" className="inline-flex min-h-11 items-center hover:text-brand hover:underline">Terms</Link>
      </p>

      {demoEnabled ? <div className="mt-7 border-t border-line pt-6">
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-ink-400">
          Just looking? Explore the live demo
        </p>
        <p className="mt-1 text-center text-xs text-ink-600">No sign-in needed. Sample data, read-only.</p>
        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {DEMO_ROLES.map(({ role, label, hint, Icon }) => (
            <button
              key={role}
              type="button"
              onClick={() => enterDemo(role)}
              disabled={Boolean(demoLoading)}
              className="bg-card group flex flex-col items-center gap-1.5 rounded-xl border border-line px-2 py-3.5 text-center transition hover:-translate-y-0.5 hover:border-brand hover:shadow-md disabled:opacity-60"
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-brand">
                {demoLoading === role ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <Icon size={18} />
                )}
              </span>
              <span className="text-sm font-semibold text-ink-950">{label}</span>
              <span className="text-[11px] leading-tight text-ink-600">{hint}</span>
            </button>
          ))}
        </div>
      </div> : null}
    </AuthSurface>
  )
}

export function SetupOwnerPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', organizationName: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    setErrors({})
    try {
      const payload = await authApi.setupOwner(form)
      const verificationId = payload?.verificationId || payload
      sessionStorage.setItem('livana_verification_id', verificationId)
      toast.success(payload?.message || 'Verification code sent.')
      navigate('/verify-owner')
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const strength = form.password ? passwordStrength(form.password) : null

  return (
    <AuthSurface>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.24em] text-gold-strong sm:text-[11px]">
          <span className="h-1.5 w-1.5 rotate-45 bg-gold" aria-hidden="true" />
          <span className="h-[1.5px] w-5 rounded-full bg-gradient-to-r from-gold to-transparent" aria-hidden="true" />
          Onboarding
        </span>
        <span className="rounded-full border border-gold/30 bg-gold-soft px-2.5 py-0.5 text-[11px] font-semibold text-gold-strong">Step 1 of 2</span>
      </div>
      <h1 className="mt-1.5 font-display text-[25px] font-semibold leading-tight text-ink-950 sm:mt-2.5 sm:text-3xl">Set up the business owner</h1>
      <p className="mt-0.5 text-[13px] text-ink-600 sm:mt-1 sm:text-sm">Create the primary owner account for your properties.</p>
      <form className="mt-4 grid gap-2.5 sm:mt-6 sm:gap-4" onSubmit={onSubmit}>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
          <Field label="Full name" required error={errors.name}>
            <Input placeholder="e.g. Aarav Sharma" value={form.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Phone" required error={errors.phone}>
            <Input placeholder="10-digit mobile" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" />
          </Field>
        </div>
        <Field label="Email" required error={errors.email}>
          <Input type="email" placeholder="owner@company.com" value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />
        </Field>
        <div>
          <PasswordField id="setup-password" value={form.password} onChange={(e) => set('password', e.target.value)} error={errors.password} autoComplete="new-password" />
          {strength ? (
            <p className="mt-1.5 text-xs text-ink-500">
              Password strength: <span className="font-semibold text-ink-800">{strength.label || strength}</span>
            </p>
          ) : null}
        </div>
        <Field label="Organization name" required error={errors.organizationName}>
          <Input placeholder="e.g. Livana Living Pvt Ltd" value={form.organizationName} onChange={(e) => set('organizationName', e.target.value)} autoComplete="organization" />
        </Field>
        {error ? (
          <div className="rounded-xl border border-danger/25 bg-danger-bg px-3.5 py-2.5 text-sm text-danger">
            {error}
          </div>
        ) : null}
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Send verification code
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-ink-600 sm:mt-6">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthSurface>
  )
}

export function VerifyOwnerPage() {
  const navigate = useNavigate()
  const [verificationId, setVerificationId] = useState('')
  const [otp, setOtp] = useState('')
  const [seconds, setSeconds] = useState(60)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setVerificationId(sessionStorage.getItem('livana_verification_id') || '')
  }, [])

  useEffect(() => {
    if (seconds <= 0) return undefined
    const t = window.setTimeout(() => setSeconds((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [seconds])

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await authApi.verifySetup({ verificationId, otp })
      sessionStorage.removeItem('livana_verification_id')
      toast.success('Owner account created. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-full bg-brand-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">
          Verification
        </span>
        <span className="text-xs font-medium text-ink-400">Step 2 of 2</span>
      </div>
      <h1 className="mt-3 font-display text-3xl text-ink-950">Verify your number</h1>
      <p className="mt-1.5 text-sm text-ink-600">Enter the 6-digit OTP. When SMS is not configured, check the server logs.</p>
      <form className="mt-6 grid gap-4" onSubmit={onSubmit}>
        <Field label="Verification ID" required>
          <Input value={verificationId} onChange={(e) => setVerificationId(e.target.value)} />
        </Field>
        <Field label="OTP" required>
          <Input
            inputMode="numeric"
            maxLength={6}
            placeholder="••••••"
            className="text-center text-lg font-semibold tracking-[0.35em]"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
          />
        </Field>
        {error ? (
          <div className="rounded-xl border border-danger/25 bg-danger-bg px-3.5 py-2.5 text-sm text-danger">
            {error}
          </div>
        ) : null}
        <Button type="submit" loading={loading} disabled={otp.length !== 6} className="w-full" size="lg">
          Verify and create account
        </Button>
      </form>
      <p className="mt-4 text-sm text-ink-400">
        {seconds > 0 ? `You can request a new OTP in ${seconds}s from setup.` : 'Return to setup to request a new OTP.'}
      </p>
    </AuthSurface>
  )
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await authApi.forgotPassword({ email })
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">Reset password</h1>
      {done ? (
        <p className="mt-4 text-sm text-ink-600">
          If an account exists with this email, a password reset link has been sent.
        </p>
      ) : (
        <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
          <Field label="Email" required>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
      <Link className="mt-6 inline-block text-sm font-medium text-brand hover:underline" to="/login">
        ← Back to sign in
      </Link>
    </AuthSurface>
  )
}

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const strength = passwordStrength(password)

  async function onSubmit(e) {
    e.preventDefault()
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await authApi.resetPassword({ token, password })
      toast.success('Password reset successfully. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">Choose a new password</h1>
      <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
        <PasswordField id="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" label="New password" />
        <div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div className="h-full bg-navy-900 transition-all" style={{ width: `${(strength.score / 5) * 100}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-400">{strength.label}</p>
        </div>
        <PasswordField id="confirm-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" label="Confirm password" />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" loading={loading} disabled={!token} className="w-full" size="lg">
          Update password
        </Button>
      </form>
    </AuthSurface>
  )
}

export function AcceptTenantPage() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await tenantApi.acceptInvite({ token, password })
      toast.success('Account activated. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">Activate tenant account</h1>
      <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
        <PasswordField id="tenant-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" loading={loading} disabled={!token} className="w-full" size="lg">
          Activate
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-600">Already have a password? <Link to="/login" className="font-medium text-brand underline-offset-4 hover:underline">Sign in</Link></p>
    </AuthSurface>
  )
}

export function ActivateManagerPage() {
  const token = window.location.pathname.split('/').pop()
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    managerApi.getInvitation(token).then(setInfo).catch((err) => setError(err.message))
  }, [token])

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await managerApi.activate(token, { password, confirmPassword })
      toast.success('Manager account activated. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">Activate manager account</h1>
      {info ? <p className="mt-2 text-sm text-ink-600">{info.manager?.name || info.managerName} · {info.property?.name}</p> : null}
      <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
        <PasswordField id="mgr-pass" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <PasswordField id="mgr-confirm" label="Confirm password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Activate
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-600">Already have a password? <Link to="/login" className="font-medium text-brand underline-offset-4 hover:underline">Sign in</Link></p>
    </AuthSurface>
  )
}

export function ActivateStaffPage() {
  const token = window.location.pathname.split('/').pop()
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    staffApi.getInvitation(token).then(setInfo).catch((err) => setError(err.message))
  }, [token])

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await staffApi.activate({ token, password })
      toast.success('Staff account activated. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">Activate staff account</h1>
      {info?.staff ? <p className="mt-2 text-sm text-ink-600">{info.staff.name} · {info.staff.designation}</p> : null}
      <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
        <PasswordField id="staff-pass" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Activate
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-600">Already have a password? <Link to="/login" className="font-medium text-brand underline-offset-4 hover:underline">Sign in</Link></p>
    </AuthSurface>
  )
}

export function ActivateAccountantPage() {
  const { token } = useParams()
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    accountantApi.openLink(token).then(setInfo).catch((err) => setError(err.message))
  }, [token])

  async function onSubmit(e) {
    e.preventDefault()
    if (password !== again) return setError('The two passwords are not the same.')
    setLoading(true)
    setError('')
    try {
      await accountantApi.useLink(token, password)
      toast.success('Your password is saved. Please sign in.')
      navigate('/login')
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSurface>
      <h1 className="font-display text-3xl text-ink-950">{info?.again ? 'Choose a new password' : 'Accountant sign-in'}</h1>
      {info ? <p className="mt-2 text-sm text-ink-600">{info.name}{info.organization ? ` · ${info.organization}` : ''}</p> : null}
      {error ? <p className="mt-6 text-sm text-danger" role="alert">{error}</p> : null}
      {info ? (
        <form className="mt-8 grid gap-4" onSubmit={onSubmit}>
          <PasswordField id="acc-pass" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <PasswordField id="acc-again" label="Password again" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
          <Button type="submit" loading={loading} disabled={password.length < 8 || !again} className="w-full" size="lg">Save password</Button>
        </form>
      ) : null}
      <p className="mt-5 text-center text-sm text-ink-600">Already have a password? <Link to="/login" className="font-medium text-brand underline-offset-4 hover:underline">Sign in</Link></p>
    </AuthSurface>
  )
}
