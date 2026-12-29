package controller

import (
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

const (
	paymentChannelProviderEpay    = "epay"
	paymentChannelProviderBepusdt = "bepusdt"
)

// publicPaymentChannel is the user-facing view of a payment channel. It never
// carries gateway addresses, merchant IDs, keys or tokens.
type publicPaymentChannel struct {
	Id                 string  `json:"id"`
	Name               string  `json:"name"`
	Provider           string  `json:"provider"`
	ChannelType        string  `json:"channel_type,omitempty"`
	TradeType          string  `json:"trade_type,omitempty"`
	MinAmount          float64 `json:"min_amount"`
	MaxAmount          float64 `json:"max_amount"`
	HideAmountOutRange bool    `json:"hide_amount_out_range"`
	FeePolicy          string  `json:"fee_policy"`
	FeeRate            float64 `json:"fee_rate"`
	FixedFee           float64 `json:"fixed_fee"`
	SortOrder          int     `json:"sort_order"`
}

func newPublicPaymentChannel(id, name, provider string, sortOrder int, limits operation_setting.PaymentChannelLimits) publicPaymentChannel {
	feePolicy := limits.FeePolicy
	if feePolicy == "" {
		feePolicy = operation_setting.FeePolicyMerchantAbsorb
	}
	return publicPaymentChannel{
		Id: id, Name: name, Provider: provider, SortOrder: sortOrder,
		MinAmount: limits.MinAmount, MaxAmount: limits.MaxAmount, HideAmountOutRange: limits.HideAmountOutRange,
		FeePolicy: feePolicy, FeeRate: limits.FeeRate, FixedFee: limits.FixedFee,
	}
}

func enabledEpayChannels() []operation_setting.EpayChannel {
	if !isPaymentComplianceConfirmed() {
		return nil
	}
	channels := operation_setting.GetEpayChannels()
	return slices.DeleteFunc(channels, func(channel operation_setting.EpayChannel) bool { return !channel.Enabled })
}

func isBepusdtTopUpEnabled() bool {
	if !isPaymentComplianceConfirmed() {
		return false
	}
	bepusdt := operation_setting.GetBepusdtSetting()
	return bepusdt.Enabled && strings.TrimSpace(bepusdt.ApiUrl) != "" && strings.TrimSpace(bepusdt.ApiToken) != ""
}

// listPublicPaymentChannels returns the enabled multi-channel Epay and
// BEpusdt channels, ordered by sort order.
func listPublicPaymentChannels() []publicPaymentChannel {
	channels := []publicPaymentChannel{}
	for _, channel := range enabledEpayChannels() {
		item := newPublicPaymentChannel(channel.Id, channel.Name, paymentChannelProviderEpay, channel.SortOrder, channel.PaymentChannelLimits)
		item.ChannelType = channel.ChannelType
		// The page disables base amounts above MaxAmount, so it also carries the
		// Epay order limit; RequestEpay enforces the limit on the payable amount.
		epayMaxBase := epayChannelMaxBaseAmount(channel.PaymentChannelLimits)
		if epayMaxBase <= 0 {
			continue
		}
		if item.MaxAmount <= 0 || item.MaxAmount > epayMaxBase {
			item.MaxAmount = epayMaxBase
		}
		channels = append(channels, item)
	}
	if isBepusdtTopUpEnabled() {
		for _, channel := range operation_setting.GetBepusdtSetting().Channels {
			if !channel.Enabled {
				continue
			}
			item := newPublicPaymentChannel(channel.Id, channel.Name, paymentChannelProviderBepusdt, channel.SortOrder, channel.PaymentChannelLimits)
			item.TradeType = channel.TradeType
			channels = append(channels, item)
		}
	}
	slices.SortStableFunc(channels, func(a, b publicPaymentChannel) int { return a.SortOrder - b.SortOrder })
	return channels
}

// legacyEpayPayMethodsHidden reports whether the multi-channel Epay
// configuration replaces the legacy Epay methods on the top-up page.
func legacyEpayPayMethodsHidden() bool {
	return len(enabledEpayChannels()) > 0
}

func newEpayChannelClient(channel operation_setting.EpayChannel) *epay.Client {
	if strings.TrimSpace(channel.PayAddress) == "" || strings.TrimSpace(channel.EpayId) == "" || strings.TrimSpace(channel.EpayKey) == "" {
		return nil
	}
	client, err := epay.NewClient(&epay.Config{PartnerID: channel.EpayId, Key: channel.EpayKey}, channel.PayAddress)
	if err != nil {
		return nil
	}
	return client
}

// resolveEpayCallbackClient picks the client whose key must verify a
// callback: the order's own channel for channel orders, the legacy gateway
// otherwise. The order is only looked up when channels are configured, so a
// legacy-only site keeps its previous callback path.
func resolveEpayCallbackClient(params map[string]string) (client *epay.Client, channelId string) {
	if operation_setting.HasEpayChannels() {
		if tradeNo := params["out_trade_no"]; tradeNo != "" {
			if topUp := model.GetTopUpByTradeNo(tradeNo); topUp != nil && topUp.ChannelId != "" {
				channel, ok := operation_setting.FindEpayChannel(topUp.ChannelId)
				if !ok {
					return nil, topUp.ChannelId
				}
				// The merchant key proves the signature; the PID must also be the
				// channel's own merchant.
				if params["pid"] != channel.EpayId {
					return nil, topUp.ChannelId
				}
				return newEpayChannelClient(channel), channel.Id
			}
		}
	}
	return GetEpayClient(), ""
}

// epayChannelMaxBaseAmount returns the largest base CNY amount, in cents,
// whose payable amount on the channel, fee included, stays within the Epay
// order limit, or 0 when none does.
func epayChannelMaxBaseAmount(limits operation_setting.PaymentChannelLimits) float64 {
	limit := decimal.NewFromFloat(operation_setting.EpayMaxPayMoney)
	base := limit
	if limits.FeePolicy == operation_setting.FeePolicyCustomerSurcharge {
		rate := decimal.NewFromFloat(limits.FeeRate).Div(decimal.NewFromInt(100))
		base = limit.Sub(decimal.NewFromFloat(limits.FixedFee)).Div(decimal.NewFromInt(1).Add(rate)).RoundFloor(2)
	}
	// Fee rounding can push the estimate a cent over the limit.
	cent := decimal.New(1, -2)
	for base.IsPositive() {
		if _, payable := limits.Fee(base.InexactFloat64()); epayPayMoneyAllowed(payable) {
			return base.InexactFloat64()
		}
		base = base.Sub(cent)
	}
	return 0
}

// round2 rounds a CNY amount to cents.
func round2(value float64) float64 {
	return decimal.NewFromFloat(value).Round(2).InexactFloat64()
}

// adminEpayChannel is the admin view of an Epay channel: the merchant key is
// replaced by whether one is stored.
type adminEpayChannel struct {
	operation_setting.EpayChannel
	EpayKeyConfigured bool `json:"epay_key_configured"`
}

type adminBepusdtSetting struct {
	operation_setting.BepusdtSetting
	ApiTokenConfigured bool   `json:"api_token_configured"`
	DefaultNotifyUrl   string `json:"default_notify_url"`
}

type paymentChannelSettings struct {
	EpayChannels []adminEpayChannel  `json:"epay_channels"`
	Bepusdt      adminBepusdtSetting `json:"bepusdt"`
}

type paymentChannelSettingsRequest struct {
	EpayChannels []operation_setting.EpayChannel `json:"epay_channels"`
	Bepusdt      operation_setting.BepusdtSetting `json:"bepusdt"`
}

func buildPaymentChannelSettings() paymentChannelSettings {
	stored := operation_setting.GetEpayChannels()
	channels := make([]adminEpayChannel, 0, len(stored))
	for _, channel := range stored {
		configured := strings.TrimSpace(channel.EpayKey) != ""
		channel.EpayKey = ""
		channels = append(channels, adminEpayChannel{EpayChannel: channel, EpayKeyConfigured: configured})
	}
	bepusdt := operation_setting.GetBepusdtSetting()
	tokenConfigured := strings.TrimSpace(bepusdt.ApiToken) != ""
	bepusdt.ApiToken = ""
	return paymentChannelSettings{
		EpayChannels: channels,
		Bepusdt: adminBepusdtSetting{
			BepusdtSetting:     bepusdt,
			ApiTokenConfigured: tokenConfigured,
			DefaultNotifyUrl:   defaultBepusdtNotifyUrl(),
		},
	}
}

// GetPaymentChannelSettings returns the multi-channel Epay and BEpusdt
// configuration with every secret removed.
func GetPaymentChannelSettings(c *gin.Context) {
	common.ApiSuccess(c, buildPaymentChannelSettings())
}

// UpdatePaymentChannelSettings saves both payment channel options. Secrets
// submitted empty keep their stored value.
func UpdatePaymentChannelSettings(c *gin.Context) {
	var request paymentChannelSettingsRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	epayChannels := operation_setting.MergeEpayChannelSecrets(request.EpayChannels, operation_setting.GetEpayChannels())
	if epayChannels == nil {
		epayChannels = []operation_setting.EpayChannel{}
	}
	bepusdt := request.Bepusdt
	bepusdt.ApiUrl = strings.TrimSpace(bepusdt.ApiUrl)
	bepusdt.NotifyUrl = strings.TrimSpace(bepusdt.NotifyUrl)
	if strings.TrimSpace(bepusdt.ApiToken) == "" {
		bepusdt.ApiToken = operation_setting.GetBepusdtSetting().ApiToken
	}
	if bepusdt.Channels == nil {
		bepusdt.Channels = []operation_setting.BepusdtChannel{}
	}
	if err := operation_setting.ValidateEpayChannels(epayChannels); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := operation_setting.ValidateBepusdtSetting(bepusdt); err != nil {
		common.ApiError(c, err)
		return
	}
	epayValue, err := common.Marshal(epayChannels)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	bepusdtValue, err := common.Marshal(bepusdt)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.UpdateOptionsBulk(map[string]string{
		operation_setting.EpayChannelsOptionKey:   string(epayValue),
		operation_setting.BepusdtSettingOptionKey: string(bepusdtValue),
	}); err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "option.update", map[string]any{
		"key": operation_setting.EpayChannelsOptionKey + "," + operation_setting.BepusdtSettingOptionKey,
	})
	common.ApiSuccess(c, buildPaymentChannelSettings())
}
