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
import { BookOpen } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'
import { cn } from '@/lib/utils'

const FALLBACK_DOCS_URL = 'https://docs.tokenlink.one'

interface DocsLinkButtonProps {
  children: ReactNode
  className?: string
}

/**
 * Outline button pointing at the docs site configured in `/api/status`
 * (`docs_link`), falling back to the TokenLink docs. External links open in a
 * new tab; a relative docs path stays inside the app router.
 */
export function DocsLinkButton(props: DocsLinkButtonProps) {
  const { status } = useStatus()
  const docsLink = status?.docs_link
  const docsUrl =
    (typeof docsLink === 'string' && docsLink.trim()) || FALLBACK_DOCS_URL
  const className = cn(
    'group border-border/50 hover:border-border hover:bg-muted/50 inline-flex h-11 items-center gap-1.5 rounded-lg px-5 text-sm font-medium',
    props.className
  )
  const link = docsUrl.startsWith('http') ? (
    <a href={docsUrl} target='_blank' rel='noopener noreferrer' />
  ) : (
    <Link to={docsUrl} />
  )

  return (
    <Button variant='outline' className={className} render={link}>
      <BookOpen className='text-muted-foreground/80 group-hover:text-foreground size-4 transition-colors duration-200' />
      <span>{props.children}</span>
    </Button>
  )
}
