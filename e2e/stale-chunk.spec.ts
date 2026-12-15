import { test, expect } from '@playwright/test'

test('a failed login chunk preserves the download error when a reload is guarded', async ({ page }) => {
  await page.route(/_Login\.[^/]*\.js(\?|$)/, route => route.abort())
  await page.addInitScript(() => {
    sessionStorage.setItem('cc-chunk-reload', String(Date.now()))
    const stub = {
      track(name: string, params?: { message?: string }) {
        if (name === 'client_error' && params?.message) {
          sessionStorage.setItem('test-client-error', params.message)
        }
      },
    }
    Object.defineProperty(window, 'umami', { configurable: true, get: () => stub, set: () => {} })
  })

  await page.goto('/login')
  await expect(page.getByText('Something went wrong')).toBeVisible()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('test-client-error')))
    .toMatch(/failed to fetch dynamically imported module.*_Login\./i)
})
