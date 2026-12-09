/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { CookieConsent, CookieSettingsButton } from '..'
import { CONSENT_STORAGE_KEY, useCookieConsentUi } from '../consent'

const UMAMI_DESCRIPTOR =
  '<script type="text/plain" data-tl-consent="analytics" data-tl-provider="umami" data-src="https://umami.example/script.js" data-website-id="site-1"></script>'
const GA_DESCRIPTOR =
  '<script type="text/plain" data-tl-consent="analytics" data-tl-provider="ga" data-id="G-TEST1"></script>'

function renderConsent(): void {
  const queryClient = new QueryClient()
  queryClient.setQueryData(STATUS_QUERY_KEY, {})
  render(
    <QueryClientProvider client={queryClient}>
      <CookieConsent />
      <CookieSettingsButton />
    </QueryClientProvider>
  )
}

function activeAnalyticsScripts(): HTMLScriptElement[] {
  return [
    ...document.head.querySelectorAll<HTMLScriptElement>('script[src]'),
  ].filter((script) => script.type !== 'text/plain')
}

beforeEach(() => {
  window.localStorage.clear()
  document.head.innerHTML = ''
  delete window.dataLayer
  delete window.gtag
  useCookieConsentUi.setState({ settingsOpen: false })
})

afterEach(() => {
  window.localStorage.clear()
  document.head.innerHTML = ''
})

describe('cookie consent gate', () => {
  test('no analytics descriptors renders no banner and no footer entry', () => {
    renderConsent()

    expect(
      screen.queryByRole('region', { name: 'Cookie consent' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Cookie settings' })
    ).not.toBeInTheDocument()
  })

  test('descriptors without a stored choice show accept and reject without loading analytics', () => {
    document.head.innerHTML = UMAMI_DESCRIPTOR

    renderConsent()

    expect(
      screen.getByRole('region', { name: 'Cookie consent' })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled()
    expect(activeAnalyticsScripts()).toHaveLength(0)
  })

  test('accept stores consent and activates umami and google analytics once', () => {
    document.head.innerHTML = UMAMI_DESCRIPTOR + GA_DESCRIPTOR
    renderConsent()

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))

    expect(
      JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? '{}')
    ).toMatchObject({ analytics: true })
    const sources = activeAnalyticsScripts().map((script) => script.src)
    expect(sources).toEqual([
      'https://umami.example/script.js',
      'https://www.googletagmanager.com/gtag/js?id=G-TEST1',
    ])
    expect(
      document.head
        .querySelector('script[src="https://umami.example/script.js"]')
        ?.getAttribute('data-website-id')
    ).toBe('site-1')
    expect(window.dataLayer).toHaveLength(2)
    expect(
      screen.queryByRole('region', { name: 'Cookie consent' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))

    expect(activeAnalyticsScripts()).toHaveLength(2)
  })

  test('reject stores refusal and never loads analytics', () => {
    document.head.innerHTML = UMAMI_DESCRIPTOR + GA_DESCRIPTOR
    renderConsent()

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))

    expect(
      JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? '{}')
    ).toMatchObject({ analytics: false })
    expect(activeAnalyticsScripts()).toHaveLength(0)
    expect(window.gtag).toBeUndefined()
    expect(
      screen.queryByRole('region', { name: 'Cookie consent' })
    ).not.toBeInTheDocument()
  })

  test('stored acceptance activates analytics on a later page load without a banner', () => {
    document.head.innerHTML = UMAMI_DESCRIPTOR
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ analytics: true, ts: 1 })
    )

    renderConsent()

    expect(activeAnalyticsScripts()).toHaveLength(1)
    expect(
      screen.queryByRole('region', { name: 'Cookie consent' })
    ).not.toBeInTheDocument()
  })

  test('footer cookie settings reopens the banner after a stored refusal', () => {
    document.head.innerHTML = UMAMI_DESCRIPTOR
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ analytics: false, ts: 1 })
    )
    renderConsent()
    expect(
      screen.queryByRole('region', { name: 'Cookie consent' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))

    expect(screen.getByRole('region', { name: 'Cookie consent' })).toHaveFocus()
    expect(activeAnalyticsScripts()).toHaveLength(0)
  })
})
