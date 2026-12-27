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

interface FeaturesProps {
  className?: string
}

interface FeaturePill {
  label: string
  icon?: string
}

export function Features(_props: FeaturesProps) {
  const { t } = useTranslation()

  const features: {
    num: string
    title: string
    desc: string
    pills: FeaturePill[]
  }[] = [
    {
      num: '01',
      title: t('Official direct connection'),
      desc: t(
        'Requests go through official channels instead of being passed along a chain of proxies. One account and one API key are enough to get started.'
      ),
      pills: TOP_MODEL_VENDORS.map((v) => ({ label: v.vendor, icon: v.icon })),
    },
    {
      num: '02',
      title: t('Never watered down, never swapped'),
      desc: t(
        'The model you choose is the matching official model, under its official model name. No other model is used in its place.'
      ),
      pills: TOP_MODEL_VENDORS.map((v) => ({ label: v.model, icon: v.icon })),
    },
    {
      num: '03',
      title: t('No VPN needed in China, multi-route acceleration'),
      desc: t(
        'Reachable directly from networks in China, with traffic scheduled across multiple routes to reduce dropped connections and lag. No VPN or extra proxy tools required.'
      ),
      pills: [
        { label: t('No VPN needed') },
        { label: t('Multi-route acceleration') },
      ],
    },
    {
      num: '04',
      title: t('Transparent billing, balance never expires'),
      desc: t(
        'Each call is charged by model price and actual usage, and every charge is listed in the usage logs. No monthly fee, and your wallet balance never expires.'
      ),
      pills: [
        { label: t('Pay as you go') },
        { label: t('No monthly fee') },
        { label: t('Wallet balance never expires') },
      ],
    },
    {
      num: '05',
      title: t('Data security'),
      desc: t(
        'Requests are encrypted over HTTPS and forwarded through official channels. If an API key leaks, disable or delete it in the console at any time.'
      ),
      pills: [
        { label: t('HTTPS encryption') },
        { label: t('Key management') },
      ],
    },
    {
      num: '06',
      title: t('High concurrency and business needs'),
      desc: t(
        'Pay-as-you-go covers everyday personal use. For high concurrency or custom business needs, contact support to learn more.'
      ),
      pills: [{ label: t('Contact support') }],
    },
  ]

  return (
    <section className='relative z-10 px-6 py-24 md:py-32'>
      <div className='mx-auto max-w-6xl'>
        <AnimateInView className='mb-16 max-w-2xl'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('Why choose TokenLink')}
          </p>
          <h2 className='text-2xl leading-tight font-bold tracking-tight text-balance md:text-3xl'>
            {t('Official direct access, usable in China, clear billing')}
          </h2>
        </AnimateInView>

        <div className='border-border/40 bg-border/40 grid gap-px overflow-hidden rounded-xl border md:grid-cols-2 lg:grid-cols-3'>
          {features.map((f, i) => (
            <AnimateInView
              key={f.num}
              delay={i * 100}
              animation='scale-in'
              className='bg-background hover:bg-muted/20 p-7 transition-colors duration-300 md:p-8'
            >
              <div className='mb-3 flex items-center gap-3'>
                <span className='border-border/40 bg-muted text-muted-foreground flex size-7 items-center justify-center rounded-md border text-[10px] font-semibold tabular-nums'>
                  {f.num}
                </span>
                <h3 className='text-sm font-semibold'>{f.title}</h3>
              </div>
              <p className='text-muted-foreground text-sm leading-relaxed'>
                {f.desc}
              </p>
              <ul className='mt-5 flex flex-wrap gap-2'>
                {f.pills.map((pill) => (
                  <li
                    key={pill.label}
                    className='border-border/40 bg-muted/20 text-foreground/75 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium'
                  >
                    {pill.icon ? (
                      <span aria-hidden='true' className='flex shrink-0'>
                        {getLobeIcon(pill.icon, 14)}
                      </span>
                    ) : null}
                    {pill.label}
                  </li>
                ))}
              </ul>
            </AnimateInView>
          ))}
        </div>
      </div>
    </section>
  )
}
