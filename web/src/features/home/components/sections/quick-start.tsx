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
import { useTranslation } from 'react-i18next'

import { AnimateInView } from '@/components/animate-in-view'

import { DocsLinkButton } from '../docs-link-button'

/**
 * Short pointer to the docs for client setup. Tool-specific configuration
 * lives in the docs site, not on the home page.
 */
export function QuickStart() {
  const { t } = useTranslation()

  return (
    <section
      aria-labelledby='home-quick-start-title'
      className='relative z-10 px-6 pb-20 md:pb-28'
    >
      <AnimateInView className='border-border/50 bg-background mx-auto flex max-w-6xl flex-col items-start gap-6 rounded-xl border p-6 md:flex-row md:items-center md:justify-between md:p-8'>
        {/* max-w-3xl keeps the description on one line at desktop widths;
            text-pretty avoids a lone trailing word when it does wrap */}
        <div className='max-w-3xl'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('Integration')}
          </p>
          <h2
            id='home-quick-start-title'
            className='text-2xl leading-tight font-bold tracking-tight md:text-3xl'
          >
            {t('Compatible with mainstream clients and tools')}
          </h2>
          <p className='text-muted-foreground mt-3 text-sm leading-relaxed text-pretty md:text-base'>
            {t(
              'Integration guides for Claude Code, Codex, Gemini CLI, Cursor, Cherry Studio and other clients are in the docs.'
            )}
          </p>
        </div>
        <DocsLinkButton className='shrink-0'>
          {t('View full docs')}
        </DocsLinkButton>
      </AnimateInView>
    </section>
  )
}
