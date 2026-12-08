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
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'

import {
  activateAnalytics,
  hasAnalyticsDescriptors,
  isAnalyticsActivated,
  readConsent,
  useCookieConsentUi,
  writeConsent,
} from './consent'

/**
 * Bottom consent banner for optional analytics. Renders nothing unless the
 * server injected an analytics descriptor (UMAMI_WEBSITE_ID /
 * GOOGLE_ANALYTICS_ID configured), so sites without analytics never show it.
 */
export function CookieConsent() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const settingsOpen = useCookieConsentUi((s) => s.settingsOpen)
  const closeSettings = useCookieConsentUi((s) => s.closeSettings)
  const [hasAnalytics] = useState(() => hasAnalyticsDescriptors(document))
  const [choice, setChoice] = useState(readConsent)
  const regionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (hasAnalytics && choice?.analytics) {
      activateAnalytics(document)
    }
  }, [hasAnalytics, choice])

  useEffect(() => {
    if (settingsOpen) {
      // Reopened from the footer: move keyboard focus to the banner.
      regionRef.current?.focus()
    }
  }, [settingsOpen])

  if (!hasAnalytics) return null
  if (choice && !settingsOpen) return null

  const handleAccept = () => {
    setChoice(writeConsent(true))
    closeSettings()
  }

  const handleReject = () => {
    const wasActivated = isAnalyticsActivated(document)
    setChoice(writeConsent(false))
    closeSettings()
    // Loaded analytics scripts cannot be unloaded in place.
    if (wasActivated) {
      window.location.reload()
    }
  }

  return (
    <section
      ref={regionRef}
      tabIndex={-1}
      role='region'
      aria-label={t('Cookie consent')}
      className='bg-background/95 border-border text-foreground supports-backdrop-filter:bg-background/80 fixed inset-x-0 bottom-0 z-50 border-t shadow-lg backdrop-blur outline-none'
    >
      <div className='mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6'>
        <p className='text-muted-foreground text-sm'>
          {t(
            'This site uses optional analytics cookies to understand how it is used. They load only if you accept, and you can change your choice at any time under Cookie settings.'
          )}
          {status?.privacy_policy_enabled && (
            <>
              {' '}
              <Link
                to='/privacy-policy'
                className='text-foreground underline underline-offset-4'
              >
                {t('Privacy Policy')}
              </Link>
            </>
          )}
        </p>
        <div className='flex shrink-0 gap-2'>
          <Button
            variant='outline'
            className='flex-1 sm:flex-none'
            onClick={handleReject}
          >
            {t('Reject')}
          </Button>
          <Button
            variant='outline'
            className='flex-1 sm:flex-none'
            onClick={handleAccept}
          >
            {t('Accept')}
          </Button>
        </div>
      </div>
    </section>
  )
}

/** Footer entry that reopens the consent banner; hidden without analytics. */
export function CookieSettingsButton(props: {
  className?: string
  leadingSeparator?: boolean
}) {
  const { t } = useTranslation()
  const openSettings = useCookieConsentUi((s) => s.openSettings)
  const [hasAnalytics] = useState(() => hasAnalyticsDescriptors(document))

  if (!hasAnalytics) return null

  return (
    <>
      {props.leadingSeparator && (
        <span aria-hidden='true' className='text-muted-foreground/30'>
          ·
        </span>
      )}
      <Button
        variant='link'
        size='xs'
        className={props.className}
        onClick={openSettings}
      >
        {t('Cookie settings')}
      </Button>
    </>
  )
}
