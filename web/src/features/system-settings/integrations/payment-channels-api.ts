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
import { api } from '@/lib/api'

// Matches controller/topup_channel.go. Secrets (epay_key, api_token) are
// never returned; submit them empty to keep the stored value.

export type FeePolicy = 'customer_surcharge' | 'merchant_absorb'
export type EpayChannelType = 'wxpay' | 'alipay'
export type BepusdtTradeType = 'usdt.trc20' | 'usdt.bep20' | 'usdt.solana'

export interface PaymentChannelLimits {
  min_amount: number
  max_amount: number
  hide_amount_out_range: boolean
  fee_policy: FeePolicy
  fee_rate: number
  fixed_fee: number
}

export interface EpayChannelConfig extends PaymentChannelLimits {
  id: string
  name: string
  channel_type: EpayChannelType
  enabled: boolean
  sort_order: number
  pay_address: string
  epay_id: string
  epay_key: string
  epay_key_configured?: boolean
}

export interface BepusdtChannelConfig extends PaymentChannelLimits {
  id: string
  name: string
  trade_type: BepusdtTradeType
  enabled: boolean
  sort_order: number
}

export interface BepusdtConfig {
  enabled: boolean
  api_url: string
  api_token: string
  notify_url: string
  channels: BepusdtChannelConfig[]
  api_token_configured?: boolean
  default_notify_url?: string
}

export interface PaymentChannelSettings {
  epay_channels: EpayChannelConfig[]
  bepusdt: BepusdtConfig
}

interface PaymentChannelSettingsResponse {
  success: boolean
  message?: string
  data?: PaymentChannelSettings
}

export const BEPUSDT_TRADE_TYPES: {
  tradeType: BepusdtTradeType
  id: string
  name: string
  network: string
}[] = [
  { tradeType: 'usdt.trc20', id: 'usdt-trc20', name: 'USDT TRC20', network: 'TRON (TRC20)' },
  { tradeType: 'usdt.bep20', id: 'usdt-bep20', name: 'USDT BSC (BEP20)', network: 'BSC (BEP20)' },
  { tradeType: 'usdt.solana', id: 'usdt-solana', name: 'USDT Solana', network: 'Solana' },
]

const DEFAULT_LIMITS: PaymentChannelLimits = {
  min_amount: 0,
  max_amount: 0,
  hide_amount_out_range: false,
  fee_policy: 'merchant_absorb',
  fee_rate: 0,
  fixed_fee: 0,
}

/**
 * Returns one channel per supported USDT network, keeping the saved ones and
 * adding disabled defaults for networks that were never configured.
 */
export function withAllBepusdtChannels(
  channels: BepusdtChannelConfig[]
): BepusdtChannelConfig[] {
  return BEPUSDT_TRADE_TYPES.map((item, index) => {
    const saved = channels.find((channel) => channel.trade_type === item.tradeType)
    return (
      saved ?? {
        ...DEFAULT_LIMITS,
        id: item.id,
        name: item.name,
        trade_type: item.tradeType,
        enabled: false,
        sort_order: index + 1,
      }
    )
  })
}

export function newEpayChannel(index: number): EpayChannelConfig {
  return {
    ...DEFAULT_LIMITS,
    id: `epay-${Date.now().toString(36)}`,
    name: '',
    channel_type: 'alipay',
    enabled: true,
    sort_order: index + 1,
    pay_address: '',
    epay_id: '',
    epay_key: '',
  }
}

export async function getPaymentChannelSettings() {
  const res = await api.get<PaymentChannelSettingsResponse>(
    '/api/option/payment_channels'
  )
  return res.data
}

export async function updatePaymentChannelSettings(
  settings: PaymentChannelSettings
) {
  const res = await api.put<PaymentChannelSettingsResponse>(
    '/api/option/payment_channels',
    settings
  )
  return res.data
}
