import { resolveSetupInbox, setupResume, type PendingSignIn } from '@/lib/setup-resume'
import { useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Button } from '@/components/shared/Button'
import { Checkbox } from '@/components/shared/Checkbox'
import { BrowserSignIn } from '@/components/auth/BrowserSignIn'
import { api, type OIDCProvider, type ServerAuthInfo } from '@/lib/api'
import { cn } from '@/lib/cn'
import { can, isWebHost } from '@/lib/capabilities'
import type { Project } from '@/lib/vikunja-types'
import type { OidcSignInMode } from '../../shared/oidc-browser'
import type { TranslationKey } from '../../shared/i18n'

/** The route groups and permissions an API token needs: Vikunja's own names, the same in every language. */
const TOKEN_PERMISSIONS: { route: string; permission: string; use: TranslationKey }[] = [
  { route: 'tasks', permission: 'read_all, create, update, delete', use: 'settings.tokenPermissions.uses.tasks' },
  { route: 'projects', permission: 'read_all, create, update, delete', use: 'settings.tokenPermissions.uses.projects' },
  { route: 'labels', permission: 'read_all, create, update, delete', use: 'settings.tokenPermissions.uses.labels' },
  { route: 'task_labels', permission: 'create, delete', use: 'settings.tokenPermissions.uses.taskLabels' },
  { route: 'task_relations', permission: 'create, delete', use: 'settings.tokenPermissions.uses.taskRelations' },
  { route: 'task_attachments', permission: 'read_all, create, delete', use: 'settings.tokenPermissions.uses.taskAttachments' },
  { route: 'project_views', permission: 'read_all', use: 'settings.tokenPermissions.uses.projectViews' },
]

function TokenPermissionsInfo() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <span className="relative ml-1 inline-flex">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex h-4 w-4 items-center justify-center rounded-full text-caption font-bold leading-none transition-colors',
          open
            ? 'bg-accent-fill text-on-accent'
            : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:bg-accent-blue/20 hover:text-accent-blue'
        )}
        aria-label={t('settings.tokenPermissions.label')}
      >
        i
      </button>
      {open && (
        <div className="absolute left-0 top-6 z-10 w-80 rounded-popover border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 shadow-lg">
          <p className="mb-2 text-xs text-[var(--text-secondary)]">
            {t('settings.tokenPermissions.intro')}
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-left text-[var(--text-secondary)]">
                <th className="pb-1.5 pr-2 font-medium">{t('settings.tokenPermissions.route')}</th>
                <th className="pb-1.5 pr-2 font-medium">{t('settings.tokenPermissions.permission')}</th>
                <th className="pb-1.5 font-medium">{t('settings.tokenPermissions.usedFor')}</th>
              </tr>
            </thead>
            <tbody className="text-[var(--text-primary)]">
              {TOKEN_PERMISSIONS.map((row, index) => (
                <tr key={row.route} className={index < TOKEN_PERMISSIONS.length - 1 ? 'border-b border-border/50' : undefined}>
                  <td className="py-1.5 pr-2 font-mono text-caption">{row.route}</td>
                  <td className="py-1.5 pr-2">{row.permission}</td>
                  <td className="py-1.5">{t(row.use)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </span>
  )
}

export { TokenPermissionsInfo }

/** The web version's "Remember on this browser" choice for an API token; its host reads the key when it saves the connection. */
const REMEMBER_TOKEN_KEY = 'vicu-web-remember-token'

function rememberTokenChoice(remember: boolean): void {
  try {
    if (remember) localStorage.setItem(REMEMBER_TOKEN_KEY, '1')
    else localStorage.removeItem(REMEMBER_TOKEN_KEY)
  } catch {
    // Storage is blocked: the token is then simply not remembered.
  }
}

type Step = 'url' | 'auth-method' | 'oidc-login' | 'oidc-totp' | 'password-login' | 'totp' | 'api-token' | 'project'

// The order the steps are reached in; a step later in it slides in from the right, an earlier one from the left.
const STEP_ORDER: Step[] = ['url', 'auth-method', 'oidc-login', 'oidc-totp', 'password-login', 'totp', 'api-token', 'project']

interface SetupViewProps {
  onComplete: () => void
}

export function SetupView({ onComplete }: SetupViewProps) {
  const { t } = useTranslation()
  // The web version is served next to its server, so the server is this page's own origin and no
  // address is asked for; its SSO sign-in leaves the page and comes back (api.pendingSignIn).
  const web = isWebHost()
  const ownServer = !can('serverChoice')
  const [step, setStep] = useState<Step>('url')
  // Which way the step slid (card 4.11a), read while rendering so the new step starts sliding in its first frame.
  const shown = useRef<{ step: Step; direction: 'forward' | 'back' | null }>({ step: 'url', direction: null })
  if (shown.current.step !== step) {
    shown.current = { step, direction: STEP_ORDER.indexOf(step) >= STEP_ORDER.indexOf(shown.current.step) ? 'forward' : 'back' }
  }
  const [url, setUrl] = useState(ownServer ? window.location.origin : '')
  // Web: keep an API token on this browser between visits (off: it is forgotten when the browser closes).
  const [rememberToken, setRememberToken] = useState(false)
  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [inboxProjectId, setInboxProjectId] = useState(0)
  // The logo is a 90 KB data URL. It is loaded here rather than imported, because SettingsView
  // imports TokenPermissionsInfo from this file and a static import would grow its chunk too.
  const [logoUrl, setLogoUrl] = useState('')

  useEffect(() => {
    let cancelled = false
    import('@/assets/vicu-logo').then(({ VICU_LOGO_DATA_URL }) => {
      if (!cancelled) setLogoUrl(VICU_LOGO_DATA_URL)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const [serverAuth, setServerAuth] = useState<ServerAuthInfo | null>(null)
  const [oidcProviders, setOidcProviders] = useState<OIDCProvider[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [oidcLogging, setOidcLogging] = useState(false)
  const [oidcError, setOidcError] = useState('')
  const [selectedOidcProvider, setSelectedOidcProvider] = useState<OIDCProvider | null>(null)
  // Sign in in Vicu's window, or in the browser ('oidc-login' step) where passkeys work.
  const [oidcMode, setOidcMode] = useState<OidcSignInMode>('window')
  const [passkeyPrompted, setPasskeyPrompted] = useState(false)
  const [authMethod, setAuthMethod] = useState<'api_token' | 'oidc' | 'password'>('api_token')

  // Password login state
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [passwordLogging, setPasswordLogging] = useState(false)
  const [passwordError, setPasswordError] = useState('')

  const [projects, setProjects] = useState<Project[]>([])
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [testError, setTestError] = useState('')
  const [saving, setSaving] = useState(false)

  const DEFAULT_URL = 'https://app.vikunja.cloud'

  const completeSetup = async (
    chosenInboxId: number,
    method: 'api_token' | 'oidc' | 'password',
    apiToken?: string,
    isLive: () => boolean = () => true,
  ) => {
    setSaving(true)
    try {
      const effectiveToken = method === 'api_token' ? (apiToken ?? token) : ''
      if (web && method === 'api_token' && effectiveToken) rememberTokenChoice(rememberToken)
      // Main merges the connection details into the existing config, so app preferences
      // are preserved. If the server URL changed it also resets account-specific data
      // (project IDs, custom lists, etc.), since those belong to the previous server/account.
      await api.saveConnectionConfig({
        vikunja_url: url.replace(/\/+$/, ''),
        api_token: effectiveToken,
        inbox_project_id: chosenInboxId,
        auth_method: method,
      })
      // If the user is coming from standalone mode, push their local tasks to
      // the freshly chosen inbox so nothing is stranded in offline-cache.json.
      if (can('standalone')) {
        try {
          const standaloneCount = await api.getStandaloneTaskCount()
          if (standaloneCount > 0 && chosenInboxId) {
            await api.uploadStandaloneTasks(chosenInboxId)
          }
        } catch {
          // Best effort — tasks stay in the local store and upload can be retried
          // by re-running setup.
        }
      }
      if (isLive()) onComplete()
    } finally {
      if (isLive()) setSaving(false)
    }
  }

  /**
   * The Inbox syncs (cross-app semantics 11.4): before asking, read the account's synced Inbox.
   * When it exists in the user's projects, reuse it and finish setup straight away; otherwise
   * ask with Vikunja's default project or a project called Inbox preselected. An API-token setup
   * passes its token, a sign-in uses the session it just stored. Offline it works as before.
   */
  const advanceAfterAuth = async (
    projectList: Project[],
    method: 'api_token' | 'oidc' | 'password',
    apiToken?: string,
    isLive: () => boolean = () => true,
  ) => {
    setAuthMethod(method)
    setProjects(projectList)
    let prefs: { inboxProjectId: number | null; defaultProjectId: number | null } | null = null
    try {
      prefs = await api.readSetupPreferences(url.replace(/\/+$/, ''), apiToken)
    } catch {
      // Nothing synced could be read: the user chooses as before.
    }
    if (!isLive()) return
    const resolved = resolveSetupInbox(projectList, prefs)
    if (resolved.kind === 'synced') {
      setInboxProjectId(resolved.inboxProjectId)
      try {
        await completeSetup(resolved.inboxProjectId, method, apiToken, isLive)
        return
      } catch {
        // Could not finish automatically: fall back to the Inbox step with it preselected.
        if (!isLive()) return
      }
    } else {
      setInboxProjectId(resolved.preselectedId)
    }
    setStep('project')
  }

  /** Ask the server how it signs people in, and go to the step that follows. */
  const discoverServer = async (
    effectiveUrl: string,
    isLive: () => boolean = () => true,
  ): Promise<ServerAuthInfo> => {
    setDiscovering(true)
    const authInfo = await api.discoverAuthMethods(effectiveUrl.replace(/\/+$/, ''))
    if (!isLive()) return authInfo
    setServerAuth(authInfo)
    setOidcProviders(authInfo.oidc_providers)
    setDiscovering(false)

    if (authInfo.local_enabled || authInfo.oidc_enabled) {
      setStep('auth-method')
    } else {
      setStep('api-token')
    }
    return authInfo
  }

  const handleUrlContinue = async () => {
    const effectiveUrl = url.trim() || DEFAULT_URL
    if (effectiveUrl !== url) setUrl(effectiveUrl)
    await discoverServer(effectiveUrl)
  }

  // Cache the one-shot pending sign-in read on mount so React StrictMode's double-effect in dev
  // does not consume and lose the redirect outcome on the first pass.
  const pendingSignInRef = useRef<Promise<PendingSignIn | null> | null>(null)

  // Without a server to choose (the web version) setup starts by asking the page's own server how it
  // signs in. On the web an SSO sign-in leaves the page and returns here: its outcome is read once,
  // and a session that already exists goes straight to choosing the Inbox.
  useEffect(() => {
    if (!ownServer) return
    let live = true
    const begin = async () => {
      if (web && !pendingSignInRef.current) {
        pendingSignInRef.current = api.pendingSignIn().catch(() => null)
      }
      const pending = pendingSignInRef.current ? await pendingSignInRef.current : null
      if (!live) return
      // A sign-in that came back and worked, or a session that is already there (a reload half way).
      if (web && setupResume(pending) === 'try-session') {
        const projectsResult = await api.fetchProjects().catch(() => null)
        if (!live) return
        if (projectsResult?.success) {
          const config = await api.getConfig().catch(() => null)
          if (!live) return
          const method = config?.auth_method === 'password' ? 'password' : config?.auth_method === 'api_token' ? 'api_token' : 'oidc'
          await advanceAfterAuth(projectsResult.data, method, undefined, () => live)
          return
        }
      }
      const authInfo = await discoverServer(window.location.origin, () => live)
      if (!live || !pending) return
      const provider = authInfo.oidc_providers.find((p) => p.key === pending.providerKey)
      if (provider) setSelectedOidcProvider(provider)
      if (pending.totpRequired && provider) {
        setOidcMode('window')
        setTotpCode('')
        if (pending.error) setOidcError(pending.error)
        setStep('oidc-totp')
      } else if (pending.error) {
        setOidcError(pending.error)
      } else if (pending.totpRequired) {
        setOidcError(t('auth.loginFailed'))
      }
    }
    void begin()
    return () => {
      live = false
    }
    // Once, when the view opens.
  }, [])

  const showBrowserSignIn = (provider: OIDCProvider, prompted: boolean) => {
    setSelectedOidcProvider(provider)
    setOidcMode('browser')
    setPasskeyPrompted(prompted)
    setOidcError('')
    setStep('oidc-login')
  }

  const handleOidcLogin = async (provider: OIDCProvider, totpPasscode?: string, mode: OidcSignInMode = oidcMode) => {
    setOidcLogging(true)
    setOidcError('')
    setSelectedOidcProvider(provider)
    setOidcMode(mode)

    // Tell the main process the URL and auth method. Main merges these into the
    // existing config, so hotkeys, theme and other preferences survive a re-login.
    await api.saveConnectionConfig({
      vikunja_url: url.replace(/\/+$/, ''),
      api_token: '',
      auth_method: 'oidc',
    })

    try {
      const signIn = mode === 'browser' ? api.oidcBrowserLogin : api.oidcLogin
      const result = await signIn(
        url.replace(/\/+$/, ''),
        provider.key,
        totpPasscode
      )

      if (result.success) {
        // Fetch projects using the now-stored OIDC token
        const projectsResult = await api.fetchProjects()
        if (projectsResult.success) {
          await advanceAfterAuth(projectsResult.data, 'oidc')
        } else {
          setOidcError(projectsResult.error)
        }
      } else if (result.totpRequired) {
        setStep('oidc-totp')
        setTotpCode('')
        if (totpPasscode) setOidcError(result.error)
      } else if (result.passkeyUnavailable) {
        showBrowserSignIn(provider, true)
      } else if (!result.cancelled) {
        setOidcError(result.error)
      }
    } catch {
      setOidcError(t('auth.loginFailed'))
    } finally {
      setOidcLogging(false)
    }
  }

  const handlePasswordLogin = async (totpPasscode?: string) => {
    setPasswordLogging(true)
    setPasswordError('')

    // Tell the main process the URL and auth method (merged into the existing config).
    await api.saveConnectionConfig({
      vikunja_url: url.replace(/\/+$/, ''),
      api_token: '',
      auth_method: 'password',
    })

    try {
      const result = await api.loginPassword(
        url.replace(/\/+$/, ''),
        username,
        password,
        totpPasscode
      )

      if (result.success) {
        const projectsResult = await api.fetchProjects()
        if (projectsResult.success) {
          await advanceAfterAuth(projectsResult.data, 'password')
        } else {
          setPasswordError(projectsResult.error)
        }
      } else if (result.totpRequired) {
        setStep('totp')
        setTotpCode('')
        if (totpPasscode) setPasswordError(result.error)
      } else {
        setPasswordError(result.error)
      }
    } catch {
      setPasswordError(t('auth.loginFailed'))
    } finally {
      setPasswordLogging(false)
    }
  }

  const handleTestConnection = async () => {
    setTestStatus('testing')
    setTestError('')
    // The web version reads this when the connection is saved: a remembered token stays on this browser.
    if (web) rememberTokenChoice(rememberToken)
    const result = await api.testConnection(url.replace(/\/+$/, ''), token)
    if (result.success) {
      setTestStatus('success')
      await advanceAfterAuth(result.data, 'api_token', token)
    } else {
      setTestStatus('error')
      setTestError(result.error)
    }
  }

  const handleSave = async () => {
    await completeSetup(inboxProjectId, authMethod)
  }

  return (
    <div className="relative flex h-screen w-screen items-center justify-center bg-[var(--bg-primary)]">
      {/* Window drag strip — frameless windows need an explicit drag region,
          especially on Wayland where the compositor can't auto-detect one. */}
      <div
        className="absolute inset-x-0 top-0 z-50 h-8"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />
      <div className="w-full max-w-md rounded-card border border-[var(--border-color)] bg-bg-card p-8 shadow-lg">
        <div className="mb-4 h-12 w-12">
          {logoUrl && <img src={logoUrl} alt="" className="h-12 w-12" />}
        </div>
        <h1 className="mb-1 text-page-title text-[var(--text-primary)]">
          {t('setup.welcome')}
        </h1>
        <p className="mb-6 text-sm text-text-secondary">
          {step === 'url' && !ownServer && t('setup.intro.url')}
          {step === 'url' && ownServer && t('setup.checking')}
          {step === 'auth-method' && t('setup.intro.authMethod')}
          {step === 'oidc-login' && t('setup.intro.oidcLogin')}
          {step === 'oidc-totp' && t('setup.intro.oidcTotp')}
          {step === 'password-login' && t('setup.intro.passwordLogin')}
          {step === 'totp' && t('setup.intro.totp')}
          {step === 'api-token' && t('setup.intro.apiToken')}
          {step === 'project' && t('setup.intro.project')}
        </p>

        <div key={step} data-step={step} data-step-direction={shown.current.direction ?? undefined} className={cn('space-y-4', shown.current.direction === 'forward' && 'vicu-step-forward', shown.current.direction === 'back' && 'vicu-step-back')}>
          {/* Step 1: URL Input */}
          {/* With the server fixed (the web version) this step has nothing to ask: discovery is already running. */}
          {step === 'url' && !ownServer && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('setup.serverUrl')}
                </label>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  // i18n-ignore: an example address
                  placeholder="https://app.vikunja.cloud"
                  className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-text-secondary/50"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !discovering) handleUrlContinue()
                  }}
                />
              </div>

              <Button
                variant="primary"
                onClick={handleUrlContinue}
                disabled={discovering}
                className="w-full"
              >
                {discovering ? t('setup.checking') : t('setup.continue')}
              </Button>

              <p className="text-center text-xs text-[var(--text-secondary)]">
                <Trans
                  i18nKey="setup.noAccount"
                  components={{
                    signUp: (
                      <button
                        type="button"
                        onClick={() => window.api.openDeepLink('https://vikunja.cloud/register')}
                        className="text-accent-blue hover:underline"
                      />
                    ),
                  }}
                />
              </p>
            </>
          )}

          {/* Step 2: Auth Method Selection */}
          {step === 'auth-method' && (
            <>
              {serverAuth?.discovery_error && (
                <div
                  role="alert"
                  className="space-y-2 rounded-control border border-danger/30 bg-danger/10 p-3 text-xs text-[var(--text-primary)]"
                >
                  <p className="font-medium text-danger">{t('setup.discoveryFailed')}</p>
                  <p className="text-[var(--text-secondary)]">
                    {ownServer ? t('setup.discoveryFailedHintWeb') : t('setup.discoveryFailedHint')}
                  </p>
                  <p className="font-mono text-caption text-[var(--text-secondary)]">
                    {serverAuth.discovery_error}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => void discoverServer(ownServer ? window.location.origin : (url.trim() || DEFAULT_URL))}
                    disabled={discovering}
                    className="w-full"
                  >
                    {discovering ? t('setup.checking') : t('setup.retry')}
                  </Button>
                </div>
              )}

              {oidcProviders.map((provider) => (
                <Button
                  key={provider.key}
                  variant="primary"
                  onClick={() => handleOidcLogin(provider, undefined, 'window')}
                  disabled={oidcLogging}
                  className="w-full"
                >
                  {oidcLogging ? t('auth.waitingForSignIn') : t('auth.signInWith', { provider: provider.name })}
                </Button>
              ))}

              {oidcProviders.length > 0 && !web && (
                <Button
                  variant="quiet"
                  onClick={() => showBrowserSignIn(oidcProviders.find((p) => p.key === selectedOidcProvider?.key) ?? oidcProviders[0], false)}
                  disabled={oidcLogging}
                  className="w-full"
                >
                  {t('auth.passkeyBrowser')}
                </Button>
              )}

              {serverAuth?.local_enabled && (
                <>
                  {oidcProviders.length > 0 && (
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-[var(--border-color)]" />
                      <span className="text-xs text-[var(--text-secondary)]">{t('setup.or')}</span>
                      <div className="h-px flex-1 bg-[var(--border-color)]" />
                    </div>
                  )}

                  <Button
                    variant={oidcProviders.length > 0 ? 'secondary' : 'primary'}
                    onClick={() => {
                      setPasswordError('')
                      setStep('password-login')
                    }}
                    className="w-full"
                  >
                    {t('setup.signInWithPassword')}
                  </Button>
                </>
              )}

              {oidcError && (
                <p className="text-xs text-danger">{oidcError}</p>
              )}

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--border-color)]" />
                <span className="text-xs text-[var(--text-secondary)]">{t('setup.or')}</span>
                <div className="h-px flex-1 bg-[var(--border-color)]" />
              </div>

              <Button variant="secondary" onClick={() => setStep('api-token')} className="w-full">
                {t('setup.useApiToken')}
              </Button>

              {!ownServer && (
                <Button variant="quiet" onClick={() => setStep('url')} className="w-full">
                  {t('auth.back')}
                </Button>
              )}
            </>
          )}

          {/* Step 2a: OIDC sign-in in the browser */}
          {step === 'oidc-login' && !web && selectedOidcProvider && (
            <>
              {oidcProviders.length > 1 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('setup.provider')}
                  </label>
                  <select
                    value={selectedOidcProvider.key}
                    onChange={(e) => {
                      const provider = oidcProviders.find((p) => p.key === e.target.value)
                      if (provider) setSelectedOidcProvider(provider)
                    }}
                    disabled={oidcLogging}
                    className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    {oidcProviders.map((p) => (
                      <option key={p.key} value={p.key}>{p.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <BrowserSignIn
                providerName={selectedOidcProvider.name}
                passkeyPrompted={passkeyPrompted}
                waiting={oidcLogging}
                error={oidcError}
                onStart={() => handleOidcLogin(selectedOidcProvider, undefined, 'browser')}
                onCancel={() => api.cancelOidcBrowserLogin()}
              />

              <Button
                variant="quiet"
                onClick={() => {
                  if (oidcLogging) void api.cancelOidcBrowserLogin()
                  setOidcError('')
                  setPasskeyPrompted(false)
                  setOidcMode('window')
                  setStep('auth-method')
                }}
                className="w-full"
              >
                {t('auth.back')}
              </Button>
            </>
          )}

          {/* Step 2b: OIDC TOTP */}
          {step === 'oidc-totp' && selectedOidcProvider && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('auth.twoFactorCode')}
                </label>
                <input
                  type="text"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-center text-lg tracking-widest text-[var(--text-primary)] placeholder:text-text-secondary/50"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && totpCode.length === 6 && !oidcLogging) {
                      handleOidcLogin(selectedOidcProvider, totpCode)
                    }
                  }}
                />
                <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                  {t('setup.totpHintSso')}
                </p>
              </div>

              <Button
                variant="primary"
                onClick={() => handleOidcLogin(selectedOidcProvider, totpCode)}
                disabled={totpCode.length !== 6 || oidcLogging}
                className="w-full"
              >
                {oidcLogging ? t('auth.waitingForSignIn') : t('auth.continueWithSso')}
              </Button>

              {oidcLogging && oidcMode === 'browser' && (
                <Button variant="secondary" onClick={() => api.cancelOidcBrowserLogin()} className="w-full">
                  {t('common.cancel')}
                </Button>
              )}

              {oidcError && (
                <p className="text-xs text-danger">{oidcError}</p>
              )}

              <Button
                variant="quiet"
                onClick={() => {
                  if (oidcLogging && oidcMode === 'browser') void api.cancelOidcBrowserLogin()
                  setTotpCode('')
                  setOidcError('')
                  setStep(oidcMode === 'browser' ? 'oidc-login' : 'auth-method')
                }}
                className="w-full"
              >
                {t('auth.back')}
              </Button>
            </>
          )}

          {/* Step 3a: Password Login */}
          {step === 'password-login' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('auth.usernameOrEmail')}
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t('auth.usernamePlaceholder')}
                  autoComplete="username"
                  className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-text-secondary/50"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && username && password) handlePasswordLogin()
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('auth.password')}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    autoComplete="current-password"
                    className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 pr-16 text-sm text-[var(--text-primary)] placeholder:text-text-secondary/50"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && username && password) handlePasswordLogin()
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? t('auth.hide') : t('auth.show')}
                  </button>
                </div>
              </div>

              <Button
                variant="primary"
                onClick={() => handlePasswordLogin()}
                disabled={!username || !password || passwordLogging}
                className="w-full"
              >
                {passwordLogging ? t('auth.signingIn') : t('auth.signIn')}
              </Button>

              {passwordError && (
                <p className="text-xs text-danger">{passwordError}</p>
              )}

              <Button
                variant="quiet"
                onClick={() => {
                  setPasswordError('')
                  setStep(serverAuth?.oidc_enabled || ownServer ? 'auth-method' : 'url')
                }}
                className="w-full"
              >
                {t('auth.back')}
              </Button>
            </>
          )}

          {/* Step 3a-ii: TOTP */}
          {step === 'totp' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('auth.twoFactorCode')}
                </label>
                <input
                  type="text"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-center text-lg tracking-widest text-[var(--text-primary)] placeholder:text-text-secondary/50"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && totpCode.length === 6) handlePasswordLogin(totpCode)
                  }}
                />
                <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                  {t('auth.totpHint')}
                </p>
              </div>

              <Button
                variant="primary"
                onClick={() => handlePasswordLogin(totpCode)}
                disabled={totpCode.length !== 6 || passwordLogging}
                className="w-full"
              >
                {passwordLogging ? t('auth.verifying') : t('auth.verify')}
              </Button>

              {passwordError && (
                <p className="text-xs text-danger">{passwordError}</p>
              )}

              <Button
                variant="quiet"
                onClick={() => {
                  setTotpCode('')
                  setPasswordError('')
                  setStep('password-login')
                }}
                className="w-full"
              >
                {t('auth.back')}
              </Button>
            </>
          )}

          {/* Step 3b: API Token */}
          {step === 'api-token' && (
            <>
              {!ownServer && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('setup.serverUrl')}
                </label>
                <div className="rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-secondary)]">
                  {url}
                </div>
              </div>
              )}

              <div>
                <label className="mb-1 flex items-center text-xs font-medium text-[var(--text-secondary)]">
                  {t('setup.apiToken')}
                  <TokenPermissionsInfo />
                </label>
                <div className="relative">
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={t('setup.apiTokenPlaceholder')}
                    className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 pr-16 text-sm text-[var(--text-primary)] placeholder:text-text-secondary/50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {showToken ? t('auth.hide') : t('auth.show')}
                  </button>
                </div>
              </div>

              {web && (
                <label className="flex cursor-pointer items-start gap-2">
                  <Checkbox checked={rememberToken} onChange={(e) => setRememberToken(e.target.checked)} />
                  <span>
                    <span className="block text-sm text-[var(--text-primary)]">{t('settings.webToken.remember')}</span>
                    <span className="block text-xs text-[var(--text-secondary)]">{t('settings.webToken.rememberHint')}</span>
                  </span>
                </label>
              )}

              <Button
                variant="primary"
                onClick={handleTestConnection}
                disabled={!token || testStatus === 'testing'}
                className="w-full"
              >
                {testStatus === 'testing' ? t('setup.testing') : t('setup.testConnection')}
              </Button>

              {testStatus === 'error' && (
                <p className="text-xs text-danger">{testError || t('setup.connectionFailed')}</p>
              )}

              <Button
                variant="quiet"
                onClick={() => {
                  setTestStatus('idle')
                  setTestError('')
                  setStep(serverAuth ? 'auth-method' : 'url')
                }}
                className="w-full"
              >
                {t('auth.back')}
              </Button>
            </>
          )}

          {/* Step 4: Inbox Project Selection */}
          {step === 'project' && (
            <>
              {authMethod === 'oidc' && (
                <p className="text-xs text-status-done">{t('setup.signedInSso')}</p>
              )}
              {authMethod === 'password' && (
                <p className="text-xs text-status-done">{t('setup.signedIn')}</p>
              )}
              {authMethod === 'api_token' && (
                <p className="text-xs text-status-done">{t('setup.connected')}</p>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('setup.inboxProject')}
                </label>
                <select
                  value={inboxProjectId}
                  onChange={(e) => setInboxProjectId(Number(e.target.value))}
                  className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value={0}>{t('setup.selectProject')}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              </div>

              <Button
                variant="primary"
                onClick={handleSave}
                disabled={!inboxProjectId || saving}
                className="w-full"
              >
                {saving ? t('setup.saving') : t('setup.saveContinue')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
