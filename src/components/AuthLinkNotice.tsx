import { useState, useEffect, type ReactNode } from 'react'
import { CheckCircle, AlertTriangle, X } from 'lucide-react'
import { buttonClass } from '../lib/buttonStyles'
import { useAuth } from '../hooks/useAuth'
import { authCallbackParams } from '../lib/authErrors'
import { trackEvent } from '../lib/analytics'

/**
 * Non-modal top notice: a dismissible toast pinned just below the header,
 * centered, above the fold. The fixed wrapper has pointer-events-none so the
 * empty gutters pass clicks through to the page (it never blocks like a modal);
 * only the card itself is interactive. `animate-enter` is reduced-motion-safe.
 */
function TopNotice({ role, borderClass, children }: { role: string; borderClass: string; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 top-16 z-[60] flex justify-center px-3 pointer-events-none">
      <div
        role={role}
        className={`pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl border bg-bg-card p-3.5 shadow-card-hover animate-enter ${borderClass}`}
      >
        {children}
      </div>
    </div>
  )
}

function DismissButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Dismiss"
      className="inline-flex h-11 w-11 -m-1.5 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-bg-card-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}

const ACK_KEY = 'cloudcertprep_verified_welcome_ack'

type Notice = { kind: 'verified' } | { kind: 'expired' } | { kind: 'error' } | { kind: 'deleted' } | null

/**
 * Read the auth redirect markers from the URL exactly once on mount. Pure read -
 * no side effects (URL stripping and localStorage writes happen in a useEffect
 * so they do not run during render, which is StrictMode-safe). Two cases land
 * on home (the Supabase Site URL):
 *   - ?verified=1                              -> post-confirm welcome (P0-2)
 *   - ?error=...&error_code=otp_expired        -> dead link (P0-3)
 * `email_unverified` is the OAuth refusal handled on /login, so it is ignored
 * here. Bails early for the ~99.9% of visits with no auth param.
 */
function readNoticeOnce(): Notice {
  if (typeof window === 'undefined') return null
  const params = authCallbackParams()
  const verified = params.get('verified') === '1'
  const deleted = params.get('account_deleted') === '1'
  const errorCode = params.get('error_code') || ''
  const errorVal = params.get('error') || ''
  const isExpired = errorCode === 'otp_expired'
  // Any OTHER non-empty error (a cancelled Google or GitHub sign-in, server_error,
  // provider misconfig) is not an expired link, so it gets neutral copy.
  // email_unverified is the OAuth refusal handled on /login, so it is ignored.
  const isOtherError = !isExpired && errorVal !== '' && errorVal !== 'email_unverified'

  if (!verified && !deleted && !isExpired && !isOtherError) return null

  if (isExpired) return { kind: 'expired' } // the actionable failure wins
  if (isOtherError) return { kind: 'error' } // transient/unknown failure, still actionable
  if (deleted) return { kind: 'deleted' } // post-deletion acknowledgement
  try {
    if (localStorage.getItem(ACK_KEY)) return null
  } catch { /* private mode: still show once for this view */ }
  return { kind: 'verified' }
}

/**
 * Home-side safety net for the two auth redirects that previously dead-ended on
 * the marketing home with no signal. Renders null for normal traffic.
 */
export default function AuthLinkNotice() {
  const [notice, setNotice] = useState<Notice>(readNoticeOnce)

  // Strip auth params from the URL and write the ack after mount so these
  // side effects don't run during render (safe if StrictMode is ever added).
  useEffect(() => {
    if (!notice) return
    const params = new URLSearchParams(window.location.search)
    ;['verified', 'account_deleted', 'error', 'error_code', 'error_description'].forEach(k => params.delete(k))
    const qs = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + (/[#&]error=/.test(window.location.hash) ? '' : window.location.hash))
    if (notice.kind === 'verified') {
      // Closes the funnel's verification-completion blind spot: fired once
      // here, gated on the same one-shot ack written right below, so a
      // refresh (URL already stripped by the replaceState above) never
      // refires it.
      trackEvent('email_verified')
      try { localStorage.setItem(ACK_KEY, new Date().toISOString()) } catch { /* private mode */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reflect the REAL session, not the URL marker: a confirm link can land here
  // without an established session (confirmed on another device, cookie not
  // persisted), in which case asserting "You are signed in" is a lie that sends
  // the user off thinking they are logged in. Resolve before claiming it.
  const { user, loading: authLoading } = useAuth()
  if (!notice) return null

  if (notice.kind === 'expired') {
    // Signed in already: the first click worked, so there is nothing to repair.
    if (authLoading || user) return null
    return (
      <TopNotice role="alert" borderClass="border-warning/40">
        <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm text-text-primary">
          <p>That link has expired or was already used. Your account may already be confirmed, so try to sign in first.</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="/login" className={buttonClass({ variant: 'brand', size: 'sm' })}>Sign in</a>
            <a href="/login?link=confirm" className="inline-flex min-h-[36px] items-center font-semibold underline">Get a new link</a>
          </div>
        </div>
        <DismissButton onClick={() => setNotice(null)} />
      </TopNotice>
    )
  }

  if (notice.kind === 'error') {
    return (
      <TopNotice role="alert" borderClass="border-warning/40">
        <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm text-text-primary">
          Sign-in did not finish. Please try again.
        </span>
        <a href="/login" className={`${buttonClass({ variant: 'brand', size: 'sm' })} shrink-0`}>
          Sign in
        </a>
        <DismissButton onClick={() => setNotice(null)} />
      </TopNotice>
    )
  }

  if (notice.kind === 'deleted') {
    return (
      <TopNotice role="status" borderClass="border-success/30">
        <CheckCircle className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm text-text-primary">
          Your account and all your data have been deleted. Thanks for trying CloudCertPrep.
        </span>
        <DismissButton onClick={() => setNotice(null)} />
      </TopNotice>
    )
  }

  // Verified case. A just-verified user who IS signed in already gets the
  // returning-user welcome hero on the home page, so a toast on top of it is
  // redundant and, on small screens, overlaps that hero's heading. So only show
  // the verified toast when the session did NOT establish - the one case where
  // there is no welcome hero and the user must still sign in.
  // Wait for auth to resolve before deciding (avoids a flash either way).
  if (authLoading) return null
  if (user) return null

  return (
    <TopNotice role="status" borderClass="border-success/30">
      <CheckCircle className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-sm text-text-primary">Your email is confirmed.</span>
      <a href="/login" className={`${buttonClass({ variant: 'brand', size: 'sm' })} shrink-0`}>
        Sign in
      </a>
      <DismissButton onClick={() => setNotice(null)} />
    </TopNotice>
  )
}
