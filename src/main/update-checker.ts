import { app } from 'electron'
import { net } from 'electron'
import { decodeUtf8Chunks } from './response-body'
import { failedUpdateStatus, updateStatusFromRelease, type UpdateStatus } from './update-version'

export type { UpdateStatus }

const GITHUB_API_URL = 'https://api.github.com/repos/rendyhd/vicu/releases/latest'
const CACHE_DURATION_MS = 60 * 60 * 1000 // 1 hour
const REQUEST_TIMEOUT_MS = 10_000

let cachedStatus: UpdateStatus | null = null
let lastCheckTime = 0
let inFlight: Promise<UpdateStatus> | null = null
let checkGeneration = 0

// A check that cannot read GitHub (no network, a timeout, an error status, an answer that is not a
// release) says so (`failed`), keeping what an earlier check found, instead of looking up to date.
function fetchLatestRelease(previous: UpdateStatus | null): Promise<UpdateStatus> {
  return new Promise((resolve) => {
    const currentVersion = app.getVersion()
    let settled = false
    let req: Electron.ClientRequest | null = null
    const finish = (status: UpdateStatus): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve(status)
    }
    const fail = (): void => finish(failedUpdateStatus(currentVersion, previous, Date.now()))

    const timeout = setTimeout(() => {
      try {
        req?.abort()
      } catch {
        // Ignore abort errors on already-closed requests.
      }
      fail()
    }, REQUEST_TIMEOUT_MS)

    try {
      req = net.request({ method: 'GET', url: GITHUB_API_URL })
      req.setHeader('Accept', 'application/vnd.github.v3+json')
      req.setHeader('User-Agent', `Vicu/${currentVersion}`)

      const bodyChunks: Buffer[] = []

      req.on('response', (response) => {
        // A network error after the headers also reaches the response; unheard it is an uncaught
        // exception in main. The request's own error listener settles the check.
        response.on('error', () => {
          fail()
        })

        response.on('data', (chunk) => {
          bodyChunks.push(Buffer.from(chunk))
        })

        response.on('end', () => {
          const body = decodeUtf8Chunks(bodyChunks)

          if (response.statusCode !== 200) {
            fail()
            return
          }

          try {
            const status = updateStatusFromRelease(currentVersion, JSON.parse(body), Date.now())
            if (status) finish(status)
            else fail()
          } catch {
            fail()
          }
        })
      })

      req.on('error', () => {
        fail()
      })

      req.end()
    } catch {
      fail()
    }
  })
}

export async function checkForUpdates(force = false): Promise<UpdateStatus> {
  const now = Date.now()
  if (!force && cachedStatus && now - lastCheckTime < CACHE_DURATION_MS) {
    return cachedStatus
  }
  if (!force && inFlight) {
    return inFlight
  }

  const gen = ++checkGeneration
  const promise = fetchLatestRelease(cachedStatus).then((status) => {
    if (gen === checkGeneration) {
      cachedStatus = status
      // A failed check is not kept for the hour: the next one asks GitHub again.
      lastCheckTime = status.failed ? 0 : Date.now()
    }
    return status
  })
  inFlight = promise
  try {
    return await promise
  } finally {
    if (inFlight === promise) inFlight = null
  }
}

export function getCachedUpdateStatus(): UpdateStatus | null {
  return cachedStatus
}
