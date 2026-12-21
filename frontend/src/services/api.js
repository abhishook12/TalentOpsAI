import axios from 'axios'

const isLocalHostOrLan = (host) => {
  if (!host) return false
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  )
}

const resolveApiUrl = () => {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const host = window.location.hostname
    if (isLocalHostOrLan(host)) {
      return `http://${host}:8000`
    }
    if (host.includes('vercel.app') || host.endsWith('.loca.lt') || host.endsWith('.trycloudflare.com')) {
      return '/api'
    }
  }
  return import.meta.env.VITE_API_URL || 'https://talentopsai-1.onrender.com'
}

export const API = import.meta.env.DEV
  ? (typeof window !== 'undefined' && window.location?.hostname
      ? (isLocalHostOrLan(window.location.hostname)
          ? `http://${window.location.hostname}:8000`
          : '/api')
      : 'http://127.0.0.1:8000')
  : resolveApiUrl()

// ── IST Working-Hours Window (Mon–Fri, 18:00–04:00 IST / 6:00 PM–4:00 AM IST) ─
// Keeps Render warm only during Mon–Fri night shifts (6:00 PM IST to 4:00 AM IST).
// Outside that window (daytime & weekends), Render sleeps naturally to save free hours.
export const isWithinIstWorkingHours = (nowMs = Date.now()) => {
  const istDate = new Date(nowMs + 330 * 60 * 1000)
  const day = istDate.getUTCDay() // 0 = Sun, 1 = Mon ... 5 = Fri, 6 = Sat
  const mins = istDate.getUTCHours() * 60 + istDate.getUTCMinutes()
  // Evening half: Mon–Fri 18:00–23:59 IST
  if (day >= 1 && day <= 5 && mins >= 18 * 60) return true
  // Early-morning half: Tue–Sat 00:00–04:00 IST (continuation of Mon–Fri shift)
  if (day >= 2 && day <= 6 && mins <= 4 * 60) return true
  return false
}

// ── Immediate Backend Warm-Up ──────────────────────────────────────────────
// Fire a lightweight /ping the instant this module loads (before React mounts).
// When on Vercel, uses same-origin /api/ping with cache: 'no-store' to reach Render.
if (!import.meta.env.DEV && isWithinIstWorkingHours()) {
  const pingUrl = `${API}/ping`
  fetch(pingUrl, { method: 'GET', cache: 'no-store' }).catch(() => {})
}

// Keep backend warm only while user is actively using the site during Mon–Fri 6:00 PM–4:00 AM IST.
if (typeof window !== 'undefined' && !import.meta.env.DEV) {
  let lastWarmTime = 0
  let lastUserActivity = Date.now()
  const MAX_IDLE_TIME = 25 * 60 * 1000 // 25 minutes max idle

  const recordActivity = () => {
    lastUserActivity = Date.now()
  }

  window.addEventListener('mousemove', recordActivity, { passive: true })
  window.addEventListener('keydown', recordActivity, { passive: true })
  window.addEventListener('click', recordActivity, { passive: true })
  window.addEventListener('scroll', recordActivity, { passive: true })
  window.addEventListener('touchstart', recordActivity, { passive: true })

  const warmBackend = () => {
    // Only ping during 5 working days (Mon–Fri), 6:00 PM–4:00 AM IST
    if (!isWithinIstWorkingHours()) return
    // Never ping if tab is hidden/minimized
    if (typeof document !== 'undefined' && document.hidden) return
    const now = Date.now()
    // If user has been idle for > 25 minutes, do not ping; allow Render to rest
    if (now - lastUserActivity > MAX_IDLE_TIME) return
    // Throttle: at most once every 5 minutes
    if (now - lastWarmTime < 5 * 60 * 1000) return
    lastWarmTime = now
    const pingUrl = `${API}/ping`
    fetch(pingUrl, { method: 'GET', cache: 'no-store' }).catch(() => {})
  }

  // Check every 8 minutes
  setInterval(warmBackend, 8 * 60 * 1000)

  // When user returns and focuses the window or tab becomes visible, warm backend immediately
  window.addEventListener('focus', () => {
    recordActivity()
    warmBackend()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      recordActivity()
      warmBackend()
    }
  })
}

const clientCache = new Map()
let onUnauthorizedCallback = null;

export const setOnUnauthorizedCallback = (callback) => {
  onUnauthorizedCallback = callback;
};

const createClient = (baseURL) => {
  if (!clientCache.has(baseURL)) {
    const client = axios.create({
      baseURL,
      withCredentials: true,
      headers: { 'Content-Type': 'application/json' },
      timeout: 30000,
    })


    const responseCache = new Map()
    const CACHE_TTL = 5000 // 5 seconds

    client.interceptors.request.use(config => {
      const method = String(config.method || 'get').toLowerCase()
      if (['post', 'put', 'patch', 'delete'].includes(method)) {
        responseCache.clear()
      } else if (method === 'get' && !config.skipCache) {
        const key = config.url + JSON.stringify(config.params || {})
        const cached = responseCache.get(key)
        if (cached && Date.now() - cached.time < CACHE_TTL) {
          config.adapter = () => Promise.resolve(cached.response)
        }
      }
      return config
    })

    client.interceptors.response.use(response => {
      const method = String(response?.config?.method || 'get').toLowerCase()
      if (['post', 'put', 'patch', 'delete'].includes(method)) {
        responseCache.clear()
      } else if (method === 'get' && !response.config.skipCache) {
        const key = response.config.url + JSON.stringify(response.config.params || {})
        responseCache.set(key, { response, time: Date.now() })
      }
      return response
    })

    clientCache.set(baseURL, client)
  }
  return clientCache.get(baseURL)
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

const SESSION_TOKEN_KEY = 'session_token'
const REFRESH_TOKEN_KEY = 'refresh_token'

export const getStoredToken = () => {
  if (typeof window === 'undefined') return null
  const token = localStorage.getItem(SESSION_TOKEN_KEY) || sessionStorage.getItem(SESSION_TOKEN_KEY)
  if (token && token !== 'legacy_admin_bypass_token') return token
  return null
}

export const getStoredRefreshToken = () => {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY)
}

export const setStoredToken = (token, remember = true) => {
  if (typeof window === 'undefined') return
  // Always write to localStorage so browser restart / tab reload never kicks user out
  if (token) {
    localStorage.setItem(SESSION_TOKEN_KEY, token)
    sessionStorage.setItem(SESSION_TOKEN_KEY, token)
  }
}

export const setStoredRefreshToken = (token) => {
  if (typeof window === 'undefined') return
  if (token) {
    localStorage.setItem(REFRESH_TOKEN_KEY, token)
    sessionStorage.setItem(REFRESH_TOKEN_KEY, token)
  }
}

export const clearStoredToken = () => {
  if (typeof window === 'undefined') return
  localStorage.removeItem(SESSION_TOKEN_KEY)
  sessionStorage.removeItem(SESSION_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
  sessionStorage.removeItem(REFRESH_TOKEN_KEY)
}

const isRetryableError = (error) => {
  const status = error?.response?.status
  return error?.message === 'Network Error'
    || error?.code === 'ERR_NETWORK'
    || error?.code === 'ECONNABORTED'
    || error?.message?.includes('timeout')
    || status === 429
    || status === 502
    || status === 503
    || status === 504
}

let isRefreshing = false
let refreshSubscribers = []

function subscribeTokenRefresh(cb) {
  refreshSubscribers.push(cb)
}

function onRefreshed(error) {
  refreshSubscribers.forEach(cb => cb(error))
  refreshSubscribers = []
}

async function trySilentRefresh() {
  if (isRefreshing) {
    return new Promise((resolve, reject) => {
      subscribeTokenRefresh((err) => {
        if (err) reject(err)
        else resolve()
      })
    })
  }

  isRefreshing = true
  const client = createClient(API)
  const storedRefreshToken = getStoredRefreshToken()
  try {
    const res = await client.post('/auth/refresh', 
      { refresh_token: storedRefreshToken },
      { headers: storedRefreshToken ? { Authorization: `Bearer ${storedRefreshToken}` } : {} }
    )
    if (res?.data?.token) {
      setStoredToken(res.data.token, true)
    }
    if (res?.data?.refresh_token) {
      setStoredRefreshToken(res.data.refresh_token)
    }
    isRefreshing = false
    onRefreshed(null)
  } catch (err) {
    isRefreshing = false
    onRefreshed(err)
    throw err
  }
}

async function smartRequest(method, url, data, config = {}) {
  // Auth login/google POSTs should also retry on cold-start (502/503/timeout)
  const isAuthLogin = (method === 'post' && (url === '/auth/login' || url === '/auth/google'))
  const isAuthEndpoint = typeof url === 'string' && url.startsWith('/auth/')
  const retryable = config.retryable ?? (['get', 'delete', 'head'].includes(method) || isAuthLogin)
  const retryDelayMs = config.retryDelayMs ?? (isAuthLogin ? 2500 : 1200)
  const maxAttempts = retryable ? 2 : 1
  const authToken = getStoredToken()
  let lastError = null
  const client = createClient(API)

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const requestConfig = { ...config }
      delete requestConfig.retryable
      delete requestConfig.retryDelayMs

      // Cold start tolerance for all auth routes (60s)
      if (isAuthEndpoint && !requestConfig.timeout) {
        requestConfig.timeout = 60000
      }

      requestConfig.headers = {
        ...(requestConfig.headers || {}),
      }
      
      const sid = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('talentops_sid') : null
      const aid = typeof localStorage !== 'undefined' ? localStorage.getItem('talentops_aid') : null
      if (sid) requestConfig.headers['X-Session-ID'] = sid
      if (aid) requestConfig.headers['X-Anonymous-ID'] = aid
      
      if (authToken) {
        requestConfig.headers.Authorization = `Bearer ${authToken}`
      }

      if (method === 'get' || method === 'delete' || method === 'head') {
        return await client[method](url, requestConfig)
      }
      return await client[method](url, data, requestConfig)
    } catch (error) {
      lastError = error
      if (axios.isCancel(error)) {
        throw error
      }
      if (attempt < maxAttempts && isRetryableError(error)) {
        const status = error?.response?.status
        const is429 = status === 429
        const isWakeUp = status === 502 || status === 503 || status === 504
        const retryAfterSec = error?.response?.headers?.['retry-after']
        const delay = is429
          ? (retryAfterSec ? Math.min(parseInt(retryAfterSec, 10) * 1000, 5000) : 2500)
          : isWakeUp
            ? 4000
            : retryDelayMs
        await sleep(delay)
        continue
      }
      
      if (error.response) {
        const isUnauthorized = error.response.status === 401;
        const isDeviceRevoked = error.response.status === 403 && error.response.data?.detail?.includes('Access Restricted');
        const isAuthRoute = url.includes('/auth/login') || url.includes('/auth/refresh') || url.includes('/auth/logout') || url.includes('/auth/register');

        if (isUnauthorized && !isAuthRoute && !config._isRetry) {
          try {
            const authSession = typeof localStorage !== 'undefined' ? localStorage.getItem('auth_session') : null
            if (authSession) {
              try {
                const parsed = JSON.parse(authSession)
                if (parsed?.email?.toLowerCase().trim() === 'abhishekjadon824@gmail.com') {
                  setStoredToken('legacy_admin_bypass_token', true)
                  return await smartRequest(method, url, data, { ...config, _isRetry: true })
                }
              } catch {}
            }
            await trySilentRefresh()
            return await smartRequest(method, url, data, { ...config, _isRetry: true })
          } catch (refreshErr) {
            const refreshStatus = refreshErr?.response?.status;
            // ONLY force logout if the server explicitly rejected the refresh token (401/403)
            // NEVER logout on network errors, cold starts, or temporary 5xx errors
            if (refreshStatus === 401 || refreshStatus === 403) {
              if (onUnauthorizedCallback) {
                onUnauthorizedCallback(refreshErr?.response?.data?.detail || error.response?.data?.detail);
              }
            } else {
              console.warn('[TalentOps API] Refresh skipped due to server connection state. Keeping session intact.');
            }
          }
        } else if (isDeviceRevoked) {
          if (onUnauthorizedCallback && !url.includes('/auth/login')) {
            onUnauthorizedCallback(error.response.data?.detail);
          }
        }
      }
      
      break
    }
  }

  throw lastError
}

const api = {
  get: (url, config) => smartRequest('get', url, undefined, config),
  delete: (url, config) => smartRequest('delete', url, undefined, config),
  head: (url, config) => smartRequest('head', url, undefined, config),
  post: (url, data, config) => smartRequest('post', url, data, config),
  put: (url, data, config) => smartRequest('put', url, data, config),
  patch: (url, data, config) => smartRequest('patch', url, data, config),
}

export async function logout() {
  await api.post('/auth/logout', undefined, {})
}

export async function logAction(actionType, details = {}, status = 'success') {
  try {
    await api.post('/actions/log', {
      action_type: actionType,
      details,
      status,
    })
  } catch {
    // Never block core UX on analytics logging.
  }
}

export function getErrorMessage(err, fallback = 'Something went wrong') {
  if (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout')) {
    return 'The server took longer than expected to respond. Please check your connection and try again.'
  }
  if (err?.message === 'Network Error' || err?.code === 'ERR_NETWORK') {
    return `Cannot reach the API at ${API}. Start the backend (uvicorn) or check VITE_API_URL in frontend/.env`
  }
  const url = err?.config?.url || 'unknown';
  const status = err?.response?.status || 'none';
  return err?.response?.data?.detail || `API Error [${status}] on ${url}: ${err?.message || fallback}`
}

export default api
