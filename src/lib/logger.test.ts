import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { logError, isAddonNoise, errorFile } from './logger'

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

  it('adds the extra fields to the event', () => {
    // Arrange
    setEnv(false, true)

    // Act
    logError('window.onerror', new Error('boom'), { file: '/_astro/x.js', line: 3, column: 7 })

    // Assert
    expect(trackEvent).toHaveBeenCalledWith('client_error', {
      context: 'window.onerror',
      message: 'boom',
      file: '/_astro/x.js',
      line: 3,
      column: 7,
    })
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

describe('isAddonNoise', () => {
  // Real messages from the client_error events (Umami, 30 days to 9 Dec 2026).
  it.each([
    "Cannot read properties of undefined (reading 'M_ID')",
    'Failed to connect to MetaMask',
    "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
    "undefined is not an object (evaluating 'window.__firefox__.reader')",
    'func sseError not found',
    'Permission denied to access property "closest"',
    'Error invoking postMessage: Java object is gone',
    'The provider is disconnected from all chains.',
  ])('is true for browser add-on noise: %s', (message) => {
    expect(isAddonNoise(new Error(message))).toBe(true)
  })

  it('is true for plain wallet disconnect objects', () => {
    expect(
      isAddonNoise({ code: 4900, message: 'The provider is disconnected from all chains.' }),
    ).toBe(true)
  })

  it.each([
    '{"code":"PGRST303","details":null,"hint":null,"message":"JWT expired"}',
    "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
    'Script error.',
    'Maximum call stack size exceeded.',
    // M_ID only counts as a whole word, so our own identifiers that contain it are kept.
    "Cannot read properties of undefined (reading 'ITEM_ID')",
  ])('is false for errors we want to see: %s', (message) => {
    expect(isAddonNoise(message)).toBe(false)
  })

  it('is false for genuine fetch errors', () => {
    expect(isAddonNoise(new Error('Failed to fetch'))).toBe(false)
  })
})

describe('errorFile', () => {
  const origin = 'https://www.cloudcertprep.io'

  it('keeps the path of our own bundled scripts', () => {
    expect(errorFile(`${origin}/_astro/MockExam.Ab12Cd.js`, origin)).toBe('/_astro/MockExam.Ab12Cd.js')
  })

  it('cuts off a query string', () => {
    expect(errorFile(`${origin}/_astro/MockExam.Ab12Cd.js?v=2`, origin)).toBe('/_astro/MockExam.Ab12Cd.js')
  })

  it('cuts off a fragment', () => {
    expect(errorFile(`${origin}/_astro/MockExam.Ab12Cd.js#section`, origin)).toBe('/_astro/MockExam.Ab12Cd.js')
  })

  it('says "other" for anything else', () => {
    expect(errorFile('chrome-extension://abc/inpage.js', origin)).toBe('other')
    expect(errorFile(`${origin}/aws/clf-c02`, origin)).toBe('other')
    expect(errorFile('', origin)).toBe('other')
  })
})
