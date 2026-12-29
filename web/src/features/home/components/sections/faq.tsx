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
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Markdown } from '@/components/ui/markdown'
import type { FAQItem } from '@/features/dashboard/types'
import { useStatus } from '@/hooks/use-status'

/**
 * Home page FAQ. The FAQ that admins maintain in the console settings
 * (`faq_enabled` / `faq` in `/api/status`) takes priority, rendered as Markdown
 * like the dashboard FAQ panel; otherwise the built-in integration questions
 * below are shown.
 */
export function FAQ() {
  const { t } = useTranslation()
  const { status } = useStatus()

  const adminItems =
    status?.faq_enabled === true && Array.isArray(status.faq)
      ? (status.faq as FAQItem[]).filter(
          (item) => item?.question?.trim() && item?.answer?.trim()
        )
      : []

  const defaultItems = [
    {
      question: t('How do I get an account?'),
      answer: t(
        'Accounts are opened for business customers. Contact us to open one; if you already have an account, sign in to the console directly.'
      ),
    },
    {
      question: t('Which clients and tools are supported?'),
      answer: t(
        'Tools that support the OpenAI, Anthropic (Claude), or Gemini API formats can usually connect, such as Claude Code, Codex CLI, Gemini CLI, Cherry Studio, Cursor, and CC Switch. See the docs for setup steps for each client.'
      ),
    },
    {
      question: t('How are API keys managed?'),
      answer: t(
        'You can create several API keys in the console and set an expiry date, a usage limit, or the models each key may call. If a key leaks, disable or delete it at any time.'
      ),
    },
    {
      question: t('Where can I see usage and charges?'),
      answer: t(
        'Each call is charged by model price and actual usage. Call time, model, token usage and the charge for each call are listed in the console usage logs.'
      ),
    },
    {
      question: t('How are my data and privacy handled?'),
      answer: t(
        'Requests are encrypted in transit over HTTPS and forwarded through official channels. The console records call time, model, token usage, and other details needed for billing and troubleshooting. Keep your API keys safe; if one leaks, you can disable or delete it in the console at any time.'
      ),
    },
  ]

  const showAdminItems = adminItems.length > 0

  return (
    <section
      aria-labelledby='home-faq-title'
      className='border-border/40 relative z-10 border-t px-6 py-24 md:py-32'
    >
      <div className='mx-auto max-w-3xl'>
        <AnimateInView className='mb-10 text-center md:mb-12'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('FAQ')}
          </p>
          <h2
            id='home-faq-title'
            className='text-2xl font-bold tracking-tight md:text-3xl'
          >
            {t('Integration FAQ')}
          </h2>
        </AnimateInView>

        <AnimateInView>
          <Accordion className='border-border/50 bg-background rounded-xl border px-5 md:px-6'>
            {showAdminItems
              ? adminItems.map((item, index) => {
                  const key = item.id ?? `admin-${index}`
                  return (
                    <AccordionItem
                      key={key}
                      value={`faq-${key}`}
                      className='border-border/50'
                    >
                      <AccordionTrigger className='py-4 text-start hover:no-underline'>
                        <Markdown className='text-sm leading-relaxed font-semibold'>
                          {item.question}
                        </Markdown>
                      </AccordionTrigger>
                      <AccordionContent className='pb-4'>
                        <Markdown className='text-muted-foreground text-sm'>
                          {item.answer}
                        </Markdown>
                      </AccordionContent>
                    </AccordionItem>
                  )
                })
              : defaultItems.map((item, index) => (
                  <AccordionItem
                    key={item.question}
                    value={`faq-default-${index}`}
                    className='border-border/50'
                  >
                    <AccordionTrigger className='py-4 text-start text-sm font-semibold hover:no-underline'>
                      {item.question}
                    </AccordionTrigger>
                    <AccordionContent className='text-muted-foreground pb-4 leading-relaxed'>
                      {item.answer}
                    </AccordionContent>
                  </AccordionItem>
                ))}
          </Accordion>
        </AnimateInView>
      </div>
    </section>
  )
}
