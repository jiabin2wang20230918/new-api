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
import { type SVGProps } from 'react'

import { cn } from '@/lib/utils'

/**
 * TokenLink "Linked T" mark (Scheme A).
 * Stadium chain-link crossbar with a stem threaded through the hole;
 * the ring bottom stroke stays in front of the stem.
 * Drawn as currentColor for crisp 24x24 sidebar / mono usage.
 */
export function Logo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      id='tokenlink-logo'
      viewBox='0 0 24 24'
      xmlns='http://www.w3.org/2000/svg'
      height='24'
      width='24'
      fill='none'
      className={cn('size-6', className)}
      {...props}
    >
      <title>TokenLink</title>
      {/* Ring (crossbar) */}
      <rect
        x='3.75'
        y='4.125'
        width='16.5'
        height='7.5'
        rx='3.75'
        stroke='currentColor'
        strokeWidth='1.95'
        strokeLinecap='round'
        strokeLinejoin='round'
        fill='none'
      />
      {/* Stem top (inside the hole, below the ring's top stroke) */}
      <path
        fill='currentColor'
        d='M10.9875 7.6125a1.0125 1.0125 0 0 1 2.025 0V9.675h-2.025Z'
      />
      {/* Stem bottom (below the ring; ring bottom stroke remains in front) */}
      <path
        fill='currentColor'
        d='M10.9875 11.625H13.0125V18.4875a1.0125 1.0125 0 0 1-2.025 0Z'
      />
    </svg>
  )
}
