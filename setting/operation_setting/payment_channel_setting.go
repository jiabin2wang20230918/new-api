package operation_setting

import (
	"regexp"
	"slices"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"

	"github.com/shopspring/decimal"
)

// Multi-channel Epay and BEpusdt settings are stored as JSON options. They
// hold secrets, so the generic option API neither returns nor accepts them;
// the dedicated payment channel endpoints mask and preserve the secrets.
const (
	EpayChannelsOptionKey   = "EpayChannels"
	BepusdtSettingOptionKey = "BepusdtSetting"

	EpayChannelTypeWxpay  = "wxpay"
	EpayChannelTypeAlipay = "alipay"

	FeePolicyCustomerSurcharge = "customer_surcharge"
	FeePolicyMerchantAbsorb    = "merchant_absorb"

	BepusdtTradeTypeTRC20  = "usdt.trc20"
	BepusdtTradeTypeBEP20  = "usdt.bep20"
	BepusdtTradeTypeSolana = "usdt.solana"
)

var BepusdtTradeTypes = []string{BepusdtTradeTypeTRC20, BepusdtTradeTypeBEP20, BepusdtTradeTypeSolana}

var paymentChannelIdPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// PaymentChannelLimits holds the amount range and fee rule shared by every
// configurable payment channel. Amounts are CNY; 0 disables a bound.
type PaymentChannelLimits struct {
	MinAmount          float64 `json:"min_amount"`
	MaxAmount          float64 `json:"max_amount"`
	HideAmountOutRange bool    `json:"hide_amount_out_range"`
	FeePolicy          string  `json:"fee_policy"`
	FeeRate            float64 `json:"fee_rate"`
	FixedFee           float64 `json:"fixed_fee"`
}

type EpayChannel struct {
	Id          string `json:"id"`
	Name        string `json:"name"`
	ChannelType string `json:"channel_type"`
	Enabled     bool   `json:"enabled"`
	SortOrder   int    `json:"sort_order"`
	PayAddress  string `json:"pay_address"`
	EpayId      string `json:"epay_id"`
	EpayKey     string `json:"epay_key"`
	PaymentChannelLimits
}

type BepusdtChannel struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	TradeType string `json:"trade_type"`
	Enabled   bool   `json:"enabled"`
	SortOrder int    `json:"sort_order"`
	PaymentChannelLimits
}

type BepusdtSetting struct {
	Enabled   bool             `json:"enabled"`
	ApiUrl    string           `json:"api_url"`
	ApiToken  string           `json:"api_token"`
	NotifyUrl string           `json:"notify_url"`
	Channels  []BepusdtChannel `json:"channels"`
}

var (
	epayChannels   atomic.Pointer[[]EpayChannel]
	bepusdtSetting atomic.Pointer[BepusdtSetting]
)

func init() {
	empty := []EpayChannel{}
	epayChannels.Store(&empty)
	defaults := BepusdtSetting{Channels: DefaultBepusdtChannels()}
	bepusdtSetting.Store(&defaults)
}

func IsPaymentChannelOptionKey(key string) bool {
	return key == EpayChannelsOptionKey || key == BepusdtSettingOptionKey
}

// DefaultBepusdtChannels lists every supported USDT network, disabled until
// the administrator turns it on.
func DefaultBepusdtChannels() []BepusdtChannel {
	return []BepusdtChannel{
		{Id: "usdt-trc20", Name: "USDT TRC20", TradeType: BepusdtTradeTypeTRC20, SortOrder: 1, PaymentChannelLimits: PaymentChannelLimits{FeePolicy: FeePolicyMerchantAbsorb}},
		{Id: "usdt-bep20", Name: "USDT BSC (BEP20)", TradeType: BepusdtTradeTypeBEP20, SortOrder: 2, PaymentChannelLimits: PaymentChannelLimits{FeePolicy: FeePolicyMerchantAbsorb}},
		{Id: "usdt-solana", Name: "USDT Solana", TradeType: BepusdtTradeTypeSolana, SortOrder: 3, PaymentChannelLimits: PaymentChannelLimits{FeePolicy: FeePolicyMerchantAbsorb}},
	}
}

// GetEpayChannels returns a copy of the configured Epay channels.
func GetEpayChannels() []EpayChannel {
	return slices.Clone(*epayChannels.Load())
}

// GetBepusdtSetting returns a copy of the BEpusdt configuration.
func GetBepusdtSetting() BepusdtSetting {
	current := *bepusdtSetting.Load()
	current.Channels = slices.Clone(current.Channels)
	return current
}

func FindEpayChannel(id string) (EpayChannel, bool) {
	for _, channel := range *epayChannels.Load() {
		if channel.Id == id {
			return channel, true
		}
	}
	return EpayChannel{}, false
}

func FindBepusdtChannel(id string) (BepusdtChannel, bool) {
	for _, channel := range bepusdtSetting.Load().Channels {
		if channel.Id == id {
			return channel, true
		}
	}
	return BepusdtChannel{}, false
}

// HasEpayChannels reports whether the multi-channel Epay configuration is in
// use. Without it the legacy single gateway options apply.
func HasEpayChannels() bool {
	return len(*epayChannels.Load()) > 0
}

func ParseEpayChannels(value string) ([]EpayChannel, error) {
	channels := []EpayChannel{}
	if strings.TrimSpace(value) == "" {
		return channels, nil
	}
	if err := common.UnmarshalJsonStr(value, &channels); err != nil {
		return nil, common.NewMessage("Invalid Epay channel configuration")
	}
	if channels == nil {
		channels = []EpayChannel{}
	}
	return channels, nil
}

func ParseBepusdtSetting(value string) (BepusdtSetting, error) {
	parsed := BepusdtSetting{}
	if strings.TrimSpace(value) == "" {
		parsed.Channels = DefaultBepusdtChannels()
		return parsed, nil
	}
	if err := common.UnmarshalJsonStr(value, &parsed); err != nil {
		return BepusdtSetting{}, common.NewMessage("Invalid BEpusdt configuration")
	}
	if parsed.Channels == nil {
		parsed.Channels = []BepusdtChannel{}
	}
	return parsed, nil
}

// ValidateEpayChannels checks a complete channel list, after secrets have
// been merged, before it is saved.
func ValidateEpayChannels(channels []EpayChannel) error {
	seen := make(map[string]struct{}, len(channels))
	for _, channel := range channels {
		if !paymentChannelIdPattern.MatchString(channel.Id) {
			return common.NewMessage("Payment channel ID may only contain letters, digits, hyphens, and underscores")
		}
		if _, ok := seen[channel.Id]; ok {
			return common.NewMessage("Duplicate payment channel ID: {{id}}", map[string]any{"id": channel.Id})
		}
		seen[channel.Id] = struct{}{}
		if strings.TrimSpace(channel.Name) == "" {
			return common.NewMessage("Payment channel name is required")
		}
		if channel.ChannelType != EpayChannelTypeWxpay && channel.ChannelType != EpayChannelTypeAlipay {
			return common.NewMessage("Epay channel type must be wxpay or alipay")
		}
		if err := channel.PaymentChannelLimits.validate(); err != nil {
			return err
		}
		if channel.Enabled && (strings.TrimSpace(channel.PayAddress) == "" || strings.TrimSpace(channel.EpayId) == "" || strings.TrimSpace(channel.EpayKey) == "") {
			return common.NewMessage("Enabled Epay channel {{name}} needs a gateway URL, merchant ID, and merchant key", map[string]any{"name": channel.Name})
		}
	}
	return nil
}

func ValidateBepusdtSetting(setting BepusdtSetting) error {
	if setting.Enabled && (strings.TrimSpace(setting.ApiUrl) == "" || strings.TrimSpace(setting.ApiToken) == "") {
		return common.NewMessage("BEpusdt needs an API URL and API token before it can be enabled")
	}
	seen := make(map[string]struct{}, len(setting.Channels))
	for _, channel := range setting.Channels {
		if !paymentChannelIdPattern.MatchString(channel.Id) {
			return common.NewMessage("Payment channel ID may only contain letters, digits, hyphens, and underscores")
		}
		if _, ok := seen[channel.Id]; ok {
			return common.NewMessage("Duplicate payment channel ID: {{id}}", map[string]any{"id": channel.Id})
		}
		seen[channel.Id] = struct{}{}
		if strings.TrimSpace(channel.Name) == "" {
			return common.NewMessage("Payment channel name is required")
		}
		if !slices.Contains(BepusdtTradeTypes, channel.TradeType) {
			return common.NewMessage("Unsupported BEpusdt trade type: {{type}}", map[string]any{"type": channel.TradeType})
		}
		if err := channel.PaymentChannelLimits.validate(); err != nil {
			return err
		}
	}
	return nil
}

func (limits PaymentChannelLimits) validate() error {
	if limits.MinAmount < 0 || limits.MaxAmount < 0 || limits.FixedFee < 0 {
		return common.NewMessage("Payment channel amounts and fees cannot be negative")
	}
	if limits.MaxAmount > 0 && limits.MinAmount > limits.MaxAmount {
		return common.NewMessage("Payment channel minimum amount cannot exceed the maximum amount")
	}
	if limits.FeeRate < 0 || limits.FeeRate >= 100 {
		return common.NewMessage("Payment channel fee rate must be between 0 and 100")
	}
	if limits.FeePolicy != "" && limits.FeePolicy != FeePolicyCustomerSurcharge && limits.FeePolicy != FeePolicyMerchantAbsorb {
		return common.NewMessage("Payment channel fee policy must be customer_surcharge or merchant_absorb")
	}
	return nil
}

// AmountInRange reports whether a CNY amount paid through the channel is
// inside the channel range.
func (limits PaymentChannelLimits) AmountInRange(payAmount float64) bool {
	if limits.MinAmount > 0 && payAmount < limits.MinAmount {
		return false
	}
	if limits.MaxAmount > 0 && payAmount > limits.MaxAmount {
		return false
	}
	return true
}

// Fee splits the CNY amount the buyer pays through the channel into the
// channel fee and the amount credited to the wallet, both in cents. The
// buyer always pays payAmount; a customer_surcharge fee
// (pay × fee_rate% + fixed_fee, rounded to cents) is deducted from the
// credit, and merchant_absorb credits the whole payment. The credit is not
// positive when the fee takes the whole payment.
func (limits PaymentChannelLimits) Fee(payAmount float64) (feeAmount float64, creditAmount float64) {
	pay := decimal.NewFromFloat(payAmount).Round(2)
	if limits.FeePolicy != FeePolicyCustomerSurcharge {
		return 0, pay.InexactFloat64()
	}
	fee := pay.Mul(decimal.NewFromFloat(limits.FeeRate)).Div(decimal.NewFromInt(100)).
		Add(decimal.NewFromFloat(limits.FixedFee)).Round(2)
	return fee.InexactFloat64(), pay.Sub(fee).InexactFloat64()
}

// MergeEpayChannelSecrets keeps the stored merchant key of a channel when the
// administrator submits it empty, which is how the masked form leaves it.
func MergeEpayChannelSecrets(incoming []EpayChannel, stored []EpayChannel) []EpayChannel {
	storedKeys := make(map[string]string, len(stored))
	for _, channel := range stored {
		storedKeys[channel.Id] = channel.EpayKey
	}
	merged := slices.Clone(incoming)
	for i := range merged {
		merged[i].Id = strings.TrimSpace(merged[i].Id)
		if strings.TrimSpace(merged[i].EpayKey) == "" {
			merged[i].EpayKey = storedKeys[merged[i].Id]
		}
	}
	return merged
}

func UpdateEpayChannelsByJSON(value string) error {
	channels, err := ParseEpayChannels(value)
	if err != nil {
		return err
	}
	epayChannels.Store(&channels)
	return nil
}

func UpdateBepusdtSettingByJSON(value string) error {
	parsed, err := ParseBepusdtSetting(value)
	if err != nil {
		return err
	}
	bepusdtSetting.Store(&parsed)
	return nil
}

// ValidatePaymentChannelOption checks a stored payment channel option value.
func ValidatePaymentChannelOption(key, value string) error {
	switch key {
	case EpayChannelsOptionKey:
		channels, err := ParseEpayChannels(value)
		if err != nil {
			return err
		}
		return ValidateEpayChannels(channels)
	case BepusdtSettingOptionKey:
		parsed, err := ParseBepusdtSetting(value)
		if err != nil {
			return err
		}
		return ValidateBepusdtSetting(parsed)
	}
	return nil
}
