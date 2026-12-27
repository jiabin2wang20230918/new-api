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

interface StatsProps {
  className?: string
}

export function Stats(_props: StatsProps) {
  const { t } = useTranslation()

  const stats = [
    {
      id: 'models',
      value: t('Official direct connection'),
      label: t('Requests go straight to official channels'),
    },
    {
      id: 'china',
      value: t('No VPN needed'),
      label: t('Works directly from networks in China'),
    },
    {
      id: 'billing',
      value: t('Pay as you go'),
      label: t('No monthly fee, every charge in the usage logs'),
    },
    {
      id: 'balance',
      value: t('No expiry'),
      label: t('Wallet balance stays until you use it'),
    },
  ]

  return (
    <div className='border-border/40 bg-muted/10 relative z-10 border-y'>
      <div className='mx-auto max-w-6xl px-6 py-10 md:py-12'>
        <div className='grid grid-cols-2 gap-8 md:grid-cols-4 md:gap-12'>
          {stats.map((s) => (
            <div key={s.id} className='flex flex-col items-center text-center'>
              <span className='text-2xl font-bold tracking-tight md:text-3xl'>
                {s.value}
              </span>
              <span className='text-muted-foreground mt-1.5 text-xs'>
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
