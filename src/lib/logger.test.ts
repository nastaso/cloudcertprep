import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { logError } from './logger'

// In production logError reports through analytics (Umami), so trackEvent is
// mocked here and each test checks what it was called with.
const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }))
vi.mock('./analytics', () => ({ trackEvent }))

// import.meta.env.DEV / .PROD are typed as readonly booleans by Vite's
// client types. vi.stubEnv only accepts strings and, in this setup, does
// not reliably coerce 'true'/'false' back into real booleans (a stubbed
// 'false' string is truthy!). Casting once here lets us assign real
// booleans directly and avoids that footgun.
const env = import.meta.env as unknown as { DEV: boolean; PROD: boolean }

function setEnv(dev: boolean, prod: boolean) {
  env.DEV = dev
  env.PROD = prod
}

describe('logError', () => {
  const originalDev = env.DEV
  const originalProd = env.PROD

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // vitest.config.ts runs this suite under environment: 'node', so there
    // is no global `window` to begin with. Stub a fresh one per test rather
    // than referencing a bare `window` (which throws ReferenceError).
    vi.stubGlobal('window', {})
  })

  afterEach(() => {
    setEnv(originalDev, originalProd)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    trackEvent.mockReset()
  })

  it('logs to console in development', () => {
    // Arrange
    setEnv(true, false)
    const err = new Error('dev boom')

    // Act
    logError('DevContext', err)

    // Assert
    expect(console.error).toHaveBeenCalledWith('[DevContext]', err)
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it('sends errors to analytics in production', () => {
    // Arrange
    setEnv(false, true)
    const err = new Error('prod boom')

    // Act
    logError('ProdContext', err)

    // Assert
    expect(trackEvent).toHaveBeenCalledWith('client_error', { context: 'ProdContext', message: 'prod boom' })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('cuts the message to 200 characters', () => {
    // Arrange
    setEnv(false, true)

    // Act
    logError('LongContext', 'x'.repeat(500))

    // Assert
    expect(trackEvent).toHaveBeenCalledWith('client_error', { context: 'LongContext', message: 'x'.repeat(200) })
  })

  it('falls back to console when tracking throws', () => {
    // Arrange
    setEnv(false, true)
    const trackErr = new Error('analytics is down')
    trackEvent.mockImplementationOnce(() => {
      throw trackErr
    })
    const err = new Error('prod boom')

    // Act
    expect(() => logError('FallbackContext', err)).not.toThrow()

    // Assert
    expect(console.error).toHaveBeenNthCalledWith(1, '[client_error tracking failed]', trackErr)
    expect(console.error).toHaveBeenNthCalledWith(2, '[FallbackContext]', err)
    expect(console.error).toHaveBeenCalledTimes(2)
  })

  it('logs to console when there is no window (prerender)', () => {
    // Arrange
    setEnv(false, true)
    vi.unstubAllGlobals()
    const err = new Error('prerender boom')

    // Act
    logError('PrerenderContext', err)

    // Assert
    expect(console.error).toHaveBeenCalledWith('[PrerenderContext]', err)
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(trackEvent).not.toHaveBeenCalled()
  })
})
