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
import { CopyButton } from '@/components/copy-button'
import { useStatus } from '@/hooks/use-status'

import { DocsLinkButton } from '../docs-link-button'

const FALLBACK_SERVER_ADDRESS = 'https://tokenlink.one'
// Placeholder only: the home page never renders a real API key.
const API_KEY_PLACEHOLDER = 'sk-your-tokenlink-key'

interface ConfigSnippetProps {
  label: string
  code: string
}

function ConfigSnippet(props: ConfigSnippetProps) {
  const { t } = useTranslation()

  return (
    <figure className='border-border/50 bg-muted/30 overflow-hidden rounded-lg border dark:border-white/[0.06] dark:bg-white/[0.02]'>
      <figcaption className='border-border/40 flex items-center justify-between gap-2 border-b py-1 pr-1 pl-3 dark:border-white/[0.05]'>
        <span className='text-muted-foreground truncate font-mono text-[11px]'>
          {props.label}
        </span>
        <CopyButton
          value={props.code}
          className='size-7'
          iconClassName='size-3.5'
          aria-label={t('Copy {{name}}', { name: props.label })}
        />
      </figcaption>
      <pre className='overflow-x-auto px-3 py-2.5 font-mono text-[12px] leading-relaxed'>
        <code>{props.code}</code>
      </pre>
    </figure>
  )
}

/**
 * Copy-ready Claude Code and Codex CLI setup, matching the TokenLink docs.
 * Claude Code speaks the Anthropic protocol and appends `/v1/messages` itself,
 * so its base URL has no `/v1`; Codex uses the OpenAI Responses API and needs
 * the `/v1` suffix.
 */
export function QuickStart() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const serverAddress =
    typeof status?.server_address === 'string'
      ? status.server_address.trim().replace(/\/+$/, '')
      : ''
  const baseUrl = serverAddress || FALLBACK_SERVER_ADDRESS

  const tools = [
    {
      id: 'claude-code',
      name: 'Claude Code',
      protocol: t(
        'Anthropic protocol. The base URL has no /v1; Claude Code adds /v1/messages itself.'
      ),
      snippets: [
        {
          label: '~/.zshrc · ~/.bashrc',
          code: [
            `export ANTHROPIC_BASE_URL="${baseUrl}"`,
            `export ANTHROPIC_AUTH_TOKEN="${API_KEY_PLACEHOLDER}"`,
          ].join('\n'),
        },
      ],
      note: t(
        'Add these lines to ~/.zshrc (macOS) or ~/.bashrc (Linux), or put the same two values under "env" in ~/.claude/settings.json.'
      ),
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      protocol: t(
        'OpenAI protocol over the Responses API. The base URL must end with /v1.'
      ),
      snippets: [
        {
          label: '~/.codex/config.toml',
          code: [
            '# ~/.codex/config.toml',
            `model = "${t('Model name copied from the console')}"`,
            'model_provider = "tokenlink"',
            '[model_providers.tokenlink]',
            'name = "TokenLink"',
            `base_url = "${baseUrl}/v1"`,
            'env_key = "TOKENLINK_API_KEY"',
            'wire_api = "responses"',
          ].join('\n'),
        },
        {
          label: 'Shell',
          code: `export TOKENLINK_API_KEY="${API_KEY_PLACEHOLDER}"`,
        },
      ],
      note: t(
        'Codex reads the API key from the TOKENLINK_API_KEY environment variable.'
      ),
    },
  ]

  return (
    <section
      aria-labelledby='home-quick-start-title'
      className='relative z-10 px-6 pb-20 md:pb-28'
    >
      <div className='mx-auto max-w-6xl'>
        <AnimateInView className='mb-10 max-w-2xl'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('Quick setup')}
          </p>
          <h2
            id='home-quick-start-title'
            className='text-2xl leading-tight font-bold tracking-tight md:text-3xl'
          >
            {t('Copy the config to connect Claude Code or Codex')}
          </h2>
          <p className='text-muted-foreground mt-3 text-sm leading-relaxed md:text-base'>
            {t(
              'Copy the config below and replace {{placeholder}} with an API key created in the console.',
              { placeholder: API_KEY_PLACEHOLDER }
            )}
          </p>
        </AnimateInView>

        <div className='grid gap-6 md:grid-cols-2'>
          {tools.map((tool, i) => (
            <AnimateInView
              key={tool.id}
              delay={i * 100}
              animation='fade-up'
              className='border-border/50 bg-background min-w-0 rounded-xl border p-6 md:p-7'
            >
              <article
                aria-labelledby={`home-quick-start-${tool.id}`}
                className='flex flex-col gap-4'
              >
                <header>
                  <h3
                    id={`home-quick-start-${tool.id}`}
                    className='text-base font-semibold'
                  >
                    {tool.name}
                  </h3>
                  <p className='text-muted-foreground mt-1 text-xs leading-relaxed'>
                    {tool.protocol}
                  </p>
                </header>
                {tool.snippets.map((snippet) => (
                  <ConfigSnippet
                    key={snippet.label}
                    label={snippet.label}
                    code={snippet.code}
                  />
                ))}
                <p className='text-muted-foreground text-xs leading-relaxed'>
                  {tool.note}
                </p>
              </article>
            </AnimateInView>
          ))}
        </div>

        <AnimateInView className='mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between'>
          <p className='text-muted-foreground text-sm leading-relaxed'>
            {t(
              'Gemini CLI, Cherry Studio, Cursor, CC Switch and other clients are covered in the docs.'
            )}
          </p>
          <DocsLinkButton className='shrink-0'>
            {t('View full docs')}
          </DocsLinkButton>
        </AnimateInView>
      </div>
    </section>
  )
}
