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
import { getLobeIcon } from '@/lib/lobe-icon'

import { TOP_MODEL_VENDORS } from '../../constants'

export function Models() {
  const { t } = useTranslation()

  return (
    <section className='border-border/40 relative z-10 border-t px-6 py-24 md:py-32'>
      <div className='mx-auto max-w-6xl'>
        <AnimateInView className='mb-16 text-center md:mb-20'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('Models')}
          </p>
          <h2 className='text-2xl font-bold tracking-tight md:text-3xl'>
            {t('Three top overseas model families, one direct entry point')}
          </h2>
        </AnimateInView>

        <div className='grid gap-6 md:grid-cols-3'>
          {TOP_MODEL_VENDORS.map((item, i) => (
            <AnimateInView
              key={item.id}
              delay={i * 120}
              animation='fade-up'
              className='border-border/50 bg-background hover:bg-muted/20 flex flex-col rounded-xl border p-7 transition-colors duration-300'
            >
              <div className='border-border/50 bg-muted/30 mb-5 flex size-12 items-center justify-center rounded-xl border'>
                <span aria-hidden='true' className='flex'>
                  {getLobeIcon(item.icon, 26)}
                </span>
              </div>
              <span className='text-muted-foreground text-xs font-medium tracking-wide'>
                {item.vendor}
              </span>
              <h3 className='mt-1 text-lg font-semibold'>{item.model}</h3>
              <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
                {t(item.description)}
              </p>
            </AnimateInView>
          ))}
        </div>
      </div>
    </section>
  )
}
