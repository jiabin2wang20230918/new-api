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
import { create } from 'zustand'

/**
 * Consent gate for optional analytics.
 *
 * The server never emits executable analytics scripts. When UMAMI_WEBSITE_ID
 * or GOOGLE_ANALYTICS_ID is configured, `main.go` injects inert
 * `<script type="text/plain" data-tl-consent="analytics">` descriptors into
 * index.html. Only after the visitor accepts do we turn them into real
 * scripts here.
 */

export const CONSENT_STORAGE_KEY = 'tokenlink:cookie-consent:v1'

const DESCRIPTOR_SELECTOR = 'script[data-tl-consent="analytics"]'
const ACTIVATED_ATTR = 'data-tl-activated'
const GA_SCRIPT_URL = 'https://www.googletagmanager.com/gtag/js?id='

export type ConsentChoice = {
  analytics: boolean
  ts: number
}

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

export function hasAnalyticsDescriptors(doc: Document): boolean {
  return doc.querySelector(DESCRIPTOR_SELECTOR) !== null
}

export function readConsent(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as ConsentChoice).analytics !== 'boolean'
    ) {
      return null
    }
    return parsed as ConsentChoice
  } catch {
    return null
  }
}

export function writeConsent(analytics: boolean): ConsentChoice {
  const choice: ConsentChoice = {
    analytics,
    ts: Math.floor(Date.now() / 1000),
  }
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(choice))
  } catch {
    // Storage may be unavailable (private mode, quota); the choice still
    // applies for the current page view.
  }
  return choice
}

export function isAnalyticsActivated(doc: Document): boolean {
  return doc.querySelector(`${DESCRIPTOR_SELECTOR}[${ACTIVATED_ATTR}]`) !== null
}

/**
 * Turn every inert analytics descriptor into a real script. Each descriptor
 * is marked once activated so repeated calls never inject twice.
 */
export function activateAnalytics(doc: Document): void {
  const descriptors = doc.querySelectorAll<HTMLScriptElement>(
    `${DESCRIPTOR_SELECTOR}:not([${ACTIVATED_ATTR}])`
  )
  for (const descriptor of descriptors) {
    descriptor.setAttribute(ACTIVATED_ATTR, 'true')
    const provider = descriptor.dataset.tlProvider

    if (provider === 'umami') {
      const src = descriptor.dataset.src ?? ''
      const websiteId = descriptor.dataset.websiteId ?? ''
      let protocol = ''
      try {
        protocol = new URL(src, doc.baseURI).protocol
      } catch {
        continue
      }
      if (!websiteId || (protocol !== 'https:' && protocol !== 'http:')) {
        continue
      }
      const script = doc.createElement('script')
      script.defer = true
      script.src = src
      script.setAttribute('data-website-id', websiteId)
      doc.head.appendChild(script)
      continue
    }

    if (provider === 'ga') {
      const id = descriptor.dataset.id ?? ''
      if (!id) continue
      const script = doc.createElement('script')
      script.async = true
      script.src = GA_SCRIPT_URL + encodeURIComponent(id)
      doc.head.appendChild(script)

      const win = doc.defaultView ?? window
      win.dataLayer = win.dataLayer ?? []
      // gtag.js expects the Arguments object itself, not an array copy.
      win.gtag = function gtag() {
        // oxlint-disable-next-line prefer-rest-params
        win.dataLayer?.push(arguments)
      }
      win.gtag('js', new Date())
      win.gtag('config', id)
    }
  }
}

type CookieConsentUiState = {
  settingsOpen: boolean
  openSettings: () => void
  closeSettings: () => void
}

/** Lets the footer "Cookie settings" entry reopen the consent banner. */
export const useCookieConsentUi = create<CookieConsentUiState>()((set) => ({
  settingsOpen: false,
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
}))
