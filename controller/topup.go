package controller

import (
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
	"github.com/shopspring/decimal"
)

func GetTopUpInfo(c *gin.Context) {
	complianceConfirmed := operation_setting.IsPaymentComplianceConfirmed()

	// Epay orders cannot charge more than EpayMaxPayMoney. A channel fee is
	// deducted from the credit, so presets, methods and the client-side
	// custom amount are limited by the money paid alone.
	group, _ := model.GetUserGroup(c.GetInt("id"), true)
	epayEnabled := isEpayTopUpEnabled() || len(enabledEpayChannels()) > 0
	amountInCNY := topUpAmountInCNY()
	var epayMaxTopUp int64
	var epayMaxPayMoney float64
	amountOptions := operation_setting.GetPaymentSetting().AmountOptions
	discount := operation_setting.GetPaymentSetting().AmountDiscount
	minTopUp := int64(operation_setting.MinTopUp)
	topUpAmountUnit := ""
	if amountInCNY {
		// Stored presets and discounts are keyed by currency units, which
		// do not apply to CNY amounts.
		topUpAmountUnit = operation_setting.QuotaDisplayTypeCNY
		minTopUp = getMinTopup()
		amountOptions = slices.DeleteFunc(slices.Clone(cnyTopUpAmountOptions), func(option int) bool { return int64(option) < minTopUp })
		discount = map[int]float64{}
	}
	if epayEnabled {
		epayMaxTopUp = getEpayMaxTopUp(group)
		epayMaxPayMoney = operation_setting.EpayMaxPayMoney
		amountOptions = limitEpayAmountOptions(amountOptions, epayMaxTopUp, group)
	}

	// 获取支付方式。复制每一项，避免把 max_topup 写进全局配置。
	payMethods := make([]map[string]string, 0, len(operation_setting.PayMethods))
	for _, method := range operation_setting.PayMethods {
		method = maps.Clone(method)
		method["max_topup"] = strconv.FormatInt(epayMaxTopUp, 10)
		payMethods = append(payMethods, method)
	}
	// Enabled multi-channel Epay channels replace the legacy Epay methods.
	if !complianceConfirmed || legacyEpayPayMethodsHidden() {
		payMethods = []map[string]string{}
	}
	paymentChannels := listPublicPaymentChannels()

	// 如果启用了 Stripe 支付，添加到支付方法列表
	if isStripeTopUpEnabled() {
		// 检查是否已经包含 Stripe
		hasStripe := false
		for _, method := range payMethods {
			if method["type"] == "stripe" {
				hasStripe = true
				break
			}
		}

		if !hasStripe {
			stripeMethod := map[string]string{
				"name":      "Stripe",
				"type":      "stripe",
				"color":     "#635BFF",
				"min_topup": strconv.Itoa(setting.StripeMinTopUp),
			}
			payMethods = append(payMethods, stripeMethod)
		}
	}

	// Waffo Pancake is displayed above the standard Waffo gateway.
	enableWaffoPancake := isWaffoPancakeTopUpEnabled()
	if enableWaffoPancake {
		hasWaffoPancake := false
		for _, method := range payMethods {
			if method["type"] == model.PaymentMethodWaffoPancake {
				hasWaffoPancake = true
				break
			}
		}

		if !hasWaffoPancake {
			payMethods = append(payMethods, map[string]string{
				"name":      "Waffo Pancake",
				"type":      model.PaymentMethodWaffoPancake,
				"color":     "#F97316",
				"min_topup": strconv.Itoa(setting.WaffoPancakeMinTopUp),
			})
		}
	}

	// 如果启用了 Waffo 支付，添加到支付方法列表
	enableWaffo := isWaffoTopUpEnabled()
	if enableWaffo {
		hasWaffo := false
		for _, method := range payMethods {
			if method["type"] == model.PaymentMethodWaffo {
				hasWaffo = true
				break
			}
		}

		if !hasWaffo {
			waffoMethod := map[string]string{
				"name":      "Waffo (Global Payment)",
				"type":      model.PaymentMethodWaffo,
				"color":     "#3B82F6",
				"min_topup": strconv.Itoa(setting.WaffoMinTopUp),
			}
			payMethods = append(payMethods, waffoMethod)
		}
	}

	data := gin.H{
		"enable_online_topup":              isEpayTopUpEnabled(),
		"enable_channel_topup":             len(paymentChannels) > 0,
		"payment_channels":                 paymentChannels,
		"enable_stripe_topup":              isStripeTopUpEnabled(),
		"enable_creem_topup":               isCreemTopUpEnabled(),
		"enable_waffo_topup":               enableWaffo,
		"enable_waffo_pancake_topup":       enableWaffoPancake,
		"enable_redemption":                complianceConfirmed,
		"payment_compliance_confirmed":     complianceConfirmed,
		"payment_compliance_terms_version": operation_setting.CurrentComplianceTermsVersion,
		"waffo_pay_methods": func() any {
			if enableWaffo {
				return setting.GetWaffoPayMethods()
			}
			return nil
		}(),
		"creem_products":          setting.CreemProducts,
		"pay_methods":             payMethods,
		"min_topup":               minTopUp,
		"topup_amount_unit":       topUpAmountUnit,
		"stripe_min_topup":        setting.StripeMinTopUp,
		"waffo_min_topup":         setting.WaffoMinTopUp,
		"waffo_pancake_min_topup": setting.WaffoPancakeMinTopUp,
		"amount_options":          amountOptions,
		"epay_max_topup":          epayMaxTopUp,
		"epay_max_pay_money":      epayMaxPayMoney,
		"discount":                discount,
		"topup_link":              common.TopUpLink,
	}
	common.ApiSuccess(c, data)
}

type EpayRequest struct {
	Amount        int64  `json:"amount"`
	PaymentMethod string `json:"payment_method"`
	// ChannelId selects a multi-channel Epay channel. Without it the legacy
	// single gateway and PaymentMethod apply.
	ChannelId string `json:"channel_id"`
}

type AmountRequest struct {
	Amount int64 `json:"amount"`
}

func GetEpayClient() *epay.Client {
	if operation_setting.PayAddress == "" || operation_setting.EpayId == "" {
		return nil
	}
	config := &epay.Config{
		PartnerID: operation_setting.EpayId,
		Key:       operation_setting.EpayKey,
	}
	if paymentSetting := operation_setting.GetPaymentSetting(); paymentSetting.EpaySignType == operation_setting.EpaySignTypeRSA {
		config.SignType = epay.SignTypeRSA
		config.MerchantPrivateKey = paymentSetting.EpayMerchantPrivateKey
		config.PlatformPublicKey = paymentSetting.EpayPlatformPublicKey
	} else if operation_setting.EpayKey == "" {
		return nil
	}
	withUrl, err := epay.NewClient(config, operation_setting.PayAddress)
	if err != nil {
		return nil
	}
	return withUrl
}

func epayCallbackPartnerMatches(client *epay.Client, params map[string]string) bool {
	if client == nil || client.Config == nil {
		return false
	}
	if !strings.EqualFold(client.Config.SignType, epay.SignTypeRSA) {
		return true
	}
	expectedPID := client.Config.PartnerID
	if strings.TrimSpace(expectedPID) == "" {
		return false
	}
	return params["pid"] == expectedPID
}

func getPayMoney(amount int64, group string) float64 {
	dAmount := decimal.NewFromInt(amount)
	// 充值金额以“展示类型”为准：
	// - USD/CNY: 前端传 amount 为金额单位；TOKENS: 前端传 tokens，需要换成 USD 金额
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		dQuotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		dAmount = dAmount.Div(dQuotaPerUnit)
	}

	topupGroupRatio := common.GetTopupGroupRatio(group)
	if topupGroupRatio == 0 {
		topupGroupRatio = 1
	}

	dTopupGroupRatio := decimal.NewFromFloat(topupGroupRatio)
	dPrice := decimal.NewFromFloat(operation_setting.Price)
	// apply optional preset discount by the original request amount (if configured), default 1.0
	discount := 1.0
	if ds, ok := operation_setting.GetPaymentSetting().AmountDiscount[int(amount)]; ok {
		if ds > 0 {
			discount = ds
		}
	}
	dDiscount := decimal.NewFromFloat(discount)

	payMoney := dAmount.Mul(dPrice).Mul(dTopupGroupRatio).Mul(dDiscount)

	return payMoney.InexactFloat64()
}

// epayPayMoneyAllowed reports whether money, rounded to the cents sent to the
// gateway, stays within the single Epay order limit.
func epayPayMoneyAllowed(money float64) bool {
	return decimal.NewFromFloat(money).Round(2).LessThanOrEqual(decimal.NewFromFloat(operation_setting.EpayMaxPayMoney))
}

func epayPayMoneyLimitError() error {
	return common.NewMessage("A single payment cannot exceed ¥{{max}}", map[string]any{"max": operation_setting.EpayMaxPayMoney})
}

// cnyTopUpAmountOptions are the wallet presets, in CNY paid, when top-up
// amounts are CNY. The largest is the Epay single-order limit: the channel
// fee is deducted from the credit, so a 2000 CNY payment is allowed.
var cnyTopUpAmountOptions = []int{100, 200, 300, 500, 1000, 2000}

// topUpAmountInCNY reports whether wallet top-up amounts (presets, the
// custom amount and the amount field of Epay, BEpusdt and /api/user/amount
// requests) are the CNY the user pays. That is the case when quotas are
// displayed in CNY, unless a gateway whose requests are in quota units
// (Stripe, Waffo, Waffo Pancake) shares the amount field.
func topUpAmountInCNY() bool {
	return operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeCNY &&
		!isStripeTopUpEnabled() && !isWaffoTopUpEnabled() && !isWaffoPancakeTopUpEnabled()
}

// topUpPayMoney is the CNY a top-up request pays: the amount itself when
// amounts are CNY, otherwise the amount priced by getPayMoney.
func topUpPayMoney(amount int64, group string) float64 {
	if topUpAmountInCNY() {
		return float64(amount)
	}
	return getPayMoney(amount, group)
}

// topUpCreditedQuota is the quota credited for creditMoney CNY out of a
// payMoney CNY payment, kept exact in decimals; validateCreditedQuota rounds
// it to a whole quota unit. With CNY amounts the credit is converted at
// Price × top-up group ratio CNY per currency unit. Otherwise the amount's
// quota is reduced by the share of the payment the fee took.
func topUpCreditedQuota(amount int64, group string, payMoney, creditMoney float64) decimal.Decimal {
	credit := decimal.NewFromFloat(creditMoney)
	if topUpAmountInCNY() {
		topupGroupRatio := common.GetTopupGroupRatio(group)
		if topupGroupRatio == 0 {
			topupGroupRatio = 1
		}
		unitMoney := decimal.NewFromFloat(operation_setting.Price).Mul(decimal.NewFromFloat(topupGroupRatio))
		if !unitMoney.IsPositive() {
			return decimal.Zero
		}
		return credit.Div(unitMoney).Mul(decimal.NewFromFloat(common.QuotaPerUnit))
	}
	pay := decimal.NewFromFloat(payMoney)
	if !pay.IsPositive() {
		return decimal.Zero
	}
	return topUpQuotaDecimal(amount).Mul(credit).Div(pay)
}

// topUpCharge is what a top-up order sends to the gateway and credits.
type topUpCharge struct {
	PayMoney      float64
	FeeAmount     float64
	CreditedQuota int
}

// quoteTopUpCharge prices a top-up request. limits are the payment channel's,
// nil for the legacy Epay gateway, which charges no fee. The user pays
// PayMoney; a customer-borne fee is deducted from what is credited.
func quoteTopUpCharge(userId int, amount int64, group string, limits *operation_setting.PaymentChannelLimits) (topUpCharge, error) {
	payMoney := round2(topUpPayMoney(amount, group))
	if payMoney < 0.01 {
		return topUpCharge{}, common.NewMessage("Payment amount is too low")
	}
	feeAmount, creditMoney := 0.0, payMoney
	if limits != nil {
		if !limits.AmountInRange(payMoney) {
			return topUpCharge{}, common.NewMessage("The top-up amount is outside the range supported by this payment channel")
		}
		feeAmount, creditMoney = limits.Fee(payMoney)
		if creditMoney <= 0 {
			return topUpCharge{}, common.NewMessage("Payment amount is too low")
		}
	}
	quota, err := validateCreditedQuota(topUpCreditedQuota(amount, group, payMoney, creditMoney))
	if err == nil {
		err = model.ValidateTopUpQuotaCapacity(userId, quota)
	}
	if err != nil {
		return topUpCharge{}, err
	}
	return topUpCharge{PayMoney: payMoney, FeeAmount: feeAmount, CreditedQuota: quota}, nil
}

// newChargedTopUp builds a pending Epay or BEpusdt order for a charge.
// Amount is the credited quota in whole currency units, for order lists; the
// wallet is credited CreditedQuota.
func newChargedTopUp(userId int, tradeNo string, charge topUpCharge) *model.TopUp {
	return &model.TopUp{
		UserId:        userId,
		Amount:        decimal.NewFromInt(int64(charge.CreditedQuota)).Div(decimal.NewFromFloat(common.QuotaPerUnit)).Round(0).IntPart(),
		Money:         charge.PayMoney,
		TradeNo:       tradeNo,
		CreateTime:    time.Now().Unix(),
		Status:        common.TopUpStatusPending,
		FeeAmount:     charge.FeeAmount,
		PayableAmount: charge.PayMoney,
		CreditedQuota: int64(charge.CreditedQuota),
	}
}

// getEpayMaxTopUp returns the largest top-up amount, in request units, whose
// undiscounted money for the group, rounded to cents, stays within the Epay
// order limit, or 0 when no positive amount fits. The channel fee is deducted
// from the credit, so it does not lower the limit. RequestEpay still checks
// the actual money.
func getEpayMaxTopUp(group string) int64 {
	if topUpAmountInCNY() {
		return int64(operation_setting.EpayMaxPayMoney)
	}
	topupGroupRatio := common.GetTopupGroupRatio(group)
	if topupGroupRatio == 0 {
		topupGroupRatio = 1
	}
	unitMoney := decimal.NewFromFloat(operation_setting.Price).Mul(decimal.NewFromFloat(topupGroupRatio))
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		unitMoney = unitMoney.Div(decimal.NewFromFloat(common.QuotaPerUnit))
	}
	if !unitMoney.IsPositive() {
		return 0
	}
	// Money is rounded to cents, so anything below limit + 0.005 rounds into it.
	ceiling := decimal.NewFromFloat(operation_setting.EpayMaxPayMoney).Add(decimal.New(5, -3))
	maxAmount := ceiling.Div(unitMoney).Floor()
	if !maxAmount.Mul(unitMoney).LessThan(ceiling) {
		maxAmount = maxAmount.Sub(decimal.NewFromInt(1))
	}
	return max(maxAmount.IntPart(), 0)
}

// limitEpayAmountOptions replaces each preset whose money would exceed the
// Epay order limit with maxTopUp, keeping the order and dropping duplicates,
// so presets stored before the limit existed still obey it.
func limitEpayAmountOptions(options []int, maxTopUp int64, group string) []int {
	limited := make([]int, 0, len(options))
	for _, option := range options {
		if !epayPayMoneyAllowed(topUpPayMoney(int64(option), group)) {
			if maxTopUp <= 0 || !epayPayMoneyAllowed(topUpPayMoney(maxTopUp, group)) {
				continue
			}
			option = int(maxTopUp)
		}
		if !slices.Contains(limited, option) {
			limited = append(limited, option)
		}
	}
	return limited
}

// getMinTopup is the smallest top-up amount in request units. With CNY
// amounts it is the CNY price of MinTopUp currency units, rounded up.
func getMinTopup() int64 {
	minTopup := operation_setting.MinTopUp
	if topUpAmountInCNY() {
		return decimal.NewFromInt(int64(minTopup)).Mul(decimal.NewFromFloat(operation_setting.Price)).Ceil().IntPart()
	}
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		dMinTopup := decimal.NewFromInt(int64(minTopup))
		dQuotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		quota, err := common.WalletQuotaFromDecimalStrict(dMinTopup.Mul(dQuotaPerUnit))
		if err != nil {
			return common.MaxWalletQuota
		}
		minTopup = quota
	}
	return int64(minTopup)
}

// topUpQuotaDecimal is the quota a top-up amount in quota request units buys.
func topUpQuotaDecimal(amount int64) decimal.Decimal {
	quota := decimal.NewFromInt(amount)
	quotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		return decimal.NewFromInt(quota.Div(quotaPerUnit).IntPart()).Mul(quotaPerUnit)
	}
	return quota.Mul(quotaPerUnit)
}

func getTopUpQuota(amount int64) (int, error) {
	return common.WalletQuotaFromDecimalStrict(topUpQuotaDecimal(amount))
}

func getMaxTopUpAmount() int64 {
	if common.QuotaPerUnit <= 0 {
		return 0
	}
	quotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
	maxStoredAmount := decimal.NewFromInt(common.MaxWalletQuota).
		Div(quotaPerUnit).
		Floor()
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		return maxStoredAmount.Add(decimal.NewFromInt(1)).
			Mul(quotaPerUnit).
			Ceil().
			Sub(decimal.NewFromInt(1)).
			IntPart()
	}
	return maxStoredAmount.IntPart()
}

func validateCreditedQuota(quota decimal.Decimal) (int, error) {
	value, err := common.WalletQuotaFromDecimalStrict(quota)
	if err != nil {
		return 0, common.NewMessage("Top-up quota exceeds the range the system can represent")
	}
	if value <= 0 {
		return 0, common.NewMessage("Top-up quota must be greater than 0")
	}
	return value, nil
}

func validateTopUpQuota(amount int64) (int, error) {
	quota, err := getTopUpQuota(amount)
	if err == nil && quota > 0 {
		return quota, nil
	}
	maxAmount := getMaxTopUpAmount()
	if maxAmount > 0 && amount > maxAmount {
		return 0, common.NewMessage("Top-up amount cannot exceed {{max}}", map[string]any{"max": maxAmount})
	}
	return 0, common.NewMessage("Invalid top-up amount")
}

// paymentError answers payment endpoints in their {"message": "error",
// "data": text} shape. When err is or wraps a *common.Message, the response
// also carries message_key and message_params for the web console.
func paymentError(c *gin.Context, err error) {
	body := gin.H{"message": "error", "data": err.Error()}
	var message *common.Message
	if errors.As(err, &message) {
		maps.Copy(body, message.Fields())
	}
	c.JSON(http.StatusOK, body)
}

func rejectInvalidCreditedQuota(c *gin.Context, userId int, quota decimal.Decimal) bool {
	creditedQuota, err := validateCreditedQuota(quota)
	if err == nil {
		err = model.ValidateTopUpQuotaCapacity(userId, creditedQuota)
	}
	if err != nil {
		paymentError(c, err)
		return true
	}
	return false
}

func rejectInvalidTopUpQuota(c *gin.Context, userId int, amount int64) bool {
	creditedQuota, err := validateTopUpQuota(amount)
	if err == nil {
		err = model.ValidateTopUpQuotaCapacity(userId, creditedQuota)
	}
	if err != nil {
		paymentError(c, err)
		return true
	}
	return false
}

func RequestEpay(c *gin.Context) {
	var req EpayRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}
	if req.Amount < getMinTopup() {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getMinTopup()}))
		return
	}
	id := c.GetInt("id")
	// With CNY amounts the credited quota is only known after the fee, so
	// quoteTopUpCharge alone validates it.
	if !topUpAmountInCNY() && rejectInvalidTopUpQuota(c, id, req.Amount) {
		return
	}

	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return
	}

	// Legacy orders pay through the single gateway without a fee. Channel
	// orders pay through the channel's own merchant, and a customer-borne
	// fee is deducted from the credit. Either way the user pays the quoted
	// money and that is what the Epay order limit applies to.
	var client *epay.Client
	var channelLimits *operation_setting.PaymentChannelLimits
	paymentMethod := req.PaymentMethod
	if req.ChannelId != "" {
		channel, ok := operation_setting.FindEpayChannel(req.ChannelId)
		if !isPaymentComplianceConfirmed() || !ok || !channel.Enabled {
			paymentError(c, common.NewMessage("Payment channel is unavailable"))
			return
		}
		channelLimits = &channel.PaymentChannelLimits
		paymentMethod = channel.ChannelType
		client = newEpayChannelClient(channel)
	} else {
		if !operation_setting.ContainsPayMethod(req.PaymentMethod) {
			paymentError(c, common.NewMessage("Payment method does not exist"))
			return
		}
		client = GetEpayClient()
	}

	charge, err := quoteTopUpCharge(id, req.Amount, group, channelLimits)
	if err != nil {
		paymentError(c, err)
		return
	}
	if !epayPayMoneyAllowed(charge.PayMoney) {
		paymentError(c, epayPayMoneyLimitError())
		return
	}

	callBackAddress := service.GetCallbackAddress()
	returnUrl, _ := url.Parse(paymentReturnPath("/usage-logs"))
	notifyUrl, _ := url.Parse(callBackAddress + "/api/user/epay/notify")
	tradeNo := fmt.Sprintf("%s%d", common.GetRandomString(6), time.Now().Unix())
	tradeNo = fmt.Sprintf("USR%dNO%s", id, tradeNo)
	if client == nil {
		paymentError(c, common.NewMessage("Payment information has not been configured by administrator"))
		return
	}
	uri, params, err := client.Purchase(&epay.PurchaseArgs{
		Type:           paymentMethod,
		ServiceTradeNo: tradeNo,
		Name:           fmt.Sprintf("TUC%d", req.Amount),
		Money:          strconv.FormatFloat(charge.PayMoney, 'f', 2, 64),
		Device:         epay.PC,
		NotifyUrl:      notifyUrl,
		ReturnUrl:      returnUrl,
	})
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Epay failed to start payment user_id=%d trade_no=%s payment_method=%s amount=%d error=%q", id, tradeNo, paymentMethod, req.Amount, err.Error()))
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}
	topUp := newChargedTopUp(id, tradeNo, charge)
	topUp.PaymentMethod = paymentMethod
	topUp.PaymentProvider = model.PaymentProviderEpay
	topUp.ChannelId = req.ChannelId
	err = topUp.Insert()
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Epay failed to create top-up order user_id=%d trade_no=%s payment_method=%s amount=%d error=%q", id, tradeNo, paymentMethod, req.Amount, err.Error()))
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("Epay top-up order created user_id=%d trade_no=%s payment_method=%s channel_id=%s amount=%d money=%.2f fee=%.2f credited_quota=%d uri=%q params=%q", id, tradeNo, paymentMethod, req.ChannelId, req.Amount, charge.PayMoney, charge.FeeAmount, charge.CreditedQuota, uri, common.GetJsonString(params)))
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": params, "url": uri})
}

// tradeNo lock
var orderLocks sync.Map
var createLock sync.Mutex

// refCountedMutex 带引用计数的互斥锁，确保最后一个使用者才从 map 中删除
type refCountedMutex struct {
	mu       sync.Mutex
	refCount int
}

// LockOrder 尝试对给定订单号加锁
func LockOrder(tradeNo string) {
	createLock.Lock()
	var rcm *refCountedMutex
	if v, ok := orderLocks.Load(tradeNo); ok {
		rcm = v.(*refCountedMutex)
	} else {
		rcm = &refCountedMutex{}
		orderLocks.Store(tradeNo, rcm)
	}
	rcm.refCount++
	createLock.Unlock()
	rcm.mu.Lock()
}

// UnlockOrder 释放给定订单号的锁
func UnlockOrder(tradeNo string) {
	v, ok := orderLocks.Load(tradeNo)
	if !ok {
		return
	}
	rcm := v.(*refCountedMutex)
	rcm.mu.Unlock()

	createLock.Lock()
	rcm.refCount--
	if rcm.refCount == 0 {
		orderLocks.Delete(tradeNo)
	}
	createLock.Unlock()
}

func EpayNotify(c *gin.Context) {
	if !isEpayWebhookEnabled() {
		logger.LogWarn(c.Request.Context(), common.LogText("Epay webhook rejected reason=webhook_disabled path=%q client_ip=%s", c.Request.RequestURI, c.ClientIP()))
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}

	var params map[string]string

	if c.Request.Method == "POST" {
		// POST 请求：从 POST body 解析参数
		if err := c.Request.ParseForm(); err != nil {
			logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to parse POST form path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), err.Error()))
			_, _ = c.Writer.Write([]byte("fail"))
			return
		}
		params = lo.Reduce(lo.Keys(c.Request.PostForm), func(r map[string]string, t string, i int) map[string]string {
			r[t] = c.Request.PostForm.Get(t)
			return r
		}, map[string]string{})
	} else {
		// GET 请求：从 URL Query 解析参数
		params = lo.Reduce(lo.Keys(c.Request.URL.Query()), func(r map[string]string, t string, i int) map[string]string {
			r[t] = c.Request.URL.Query().Get(t)
			return r
		}, map[string]string{})
	}
	logger.LogInfo(c.Request.Context(), common.LogText("Epay webhook received request path=%q client_ip=%s method=%s params=%q", c.Request.RequestURI, c.ClientIP(), c.Request.Method, common.GetJsonString(params)))

	if len(params) == 0 {
		logger.LogWarn(c.Request.Context(), common.LogText("Epay webhook params are empty path=%q client_ip=%s", c.Request.RequestURI, c.ClientIP()))
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}
	client, channelId := resolveEpayCallbackClient(params)
	if client == nil {
		logger.LogError(c.Request.Context(), common.LogText("Epay client is not initialized path=%q client_ip=%s", c.Request.RequestURI, c.ClientIP()))
		_, err := c.Writer.Write([]byte("fail"))
		if err != nil {
			logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to write response path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), err.Error()))
		}
		return
	}
	verifyInfo, err := client.Verify(params)
	if err != nil || !verifyInfo.VerifyStatus {
		if _, writeErr := c.Writer.Write([]byte("fail")); writeErr != nil {
			logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to write response path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), writeErr.Error()))
		}
		if err != nil {
			logger.LogWarn(c.Request.Context(), common.LogText("Epay webhook signature verification failed path=%q client_ip=%s verify_error=%q", c.Request.RequestURI, c.ClientIP(), err.Error()))
		} else {
			logger.LogWarn(c.Request.Context(), common.LogText("Epay webhook signature verification failed path=%q client_ip=%s verify_status=false", c.Request.RequestURI, c.ClientIP()))
		}
		return
	}
	if !epayCallbackPartnerMatches(client, params) {
		if _, writeErr := c.Writer.Write([]byte("fail")); writeErr != nil {
			logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to write response path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), writeErr.Error()))
		}
		logger.LogWarn(c.Request.Context(), common.LogText("Epay webhook partner id mismatch path=%q client_ip=%s callback_pid=%q", c.Request.RequestURI, c.ClientIP(), params["pid"]))
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("Epay webhook signature verified trade_no=%s callback_type=%s trade_status=%s client_ip=%s verify_info=%q", verifyInfo.ServiceTradeNo, verifyInfo.Type, verifyInfo.TradeStatus, c.ClientIP(), common.GetJsonString(verifyInfo)))

	if verifyInfo.TradeStatus == epay.StatusTradeSuccess {
		// 进程内锁只是优化；重复/并发回调的正确性由 RechargeEpay 的
		// 数据库行锁 + 事务内状态校验保证（多实例部署下同样安全）。
		LockOrder(verifyInfo.ServiceTradeNo)
		defer UnlockOrder(verifyInfo.ServiceTradeNo)
		alreadyDone, err := model.RechargeEpay(verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP(), model.EpayCallbackCheck{
			ChannelId: channelId,
			PaidMoney: params["money"],
		})
		if err != nil {
			switch {
			case errors.Is(err, model.ErrTopUpNotFound):
				logger.LogWarn(c.Request.Context(), common.LogText("Epay callback order not found trade_no=%s callback_type=%s client_ip=%s verify_info=%q", verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP(), common.GetJsonString(verifyInfo)))
			case errors.Is(err, model.ErrPaymentChannelMismatch):
				logger.LogWarn(c.Request.Context(), common.LogText("Epay callback verified by a key that does not belong to the order trade_no=%s channel_id=%s client_ip=%s", verifyInfo.ServiceTradeNo, channelId, c.ClientIP()))
			case errors.Is(err, model.ErrPaymentAmountMismatch):
				logger.LogWarn(c.Request.Context(), common.LogText("Epay callback amount does not match the order trade_no=%s money=%q client_ip=%s", verifyInfo.ServiceTradeNo, params["money"], c.ClientIP()))
			case errors.Is(err, model.ErrPaymentMethodMismatch):
				logger.LogWarn(c.Request.Context(), common.LogText("Epay order payment gateway mismatch trade_no=%s callback_type=%s client_ip=%s", verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP()))
			case errors.Is(err, model.ErrTopUpStatusInvalid):
				logger.LogWarn(c.Request.Context(), common.LogText("Epay order status invalid trade_no=%s callback_type=%s client_ip=%s", verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP()))
			default:
				logger.LogError(c.Request.Context(), common.LogText("Epay top-up processing failed trade_no=%s client_ip=%s error=%q", verifyInfo.ServiceTradeNo, c.ClientIP(), err.Error()))
			}
			if _, writeErr := c.Writer.Write([]byte("fail")); writeErr != nil {
				logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to write response trade_no=%s client_ip=%s error=%q", verifyInfo.ServiceTradeNo, c.ClientIP(), writeErr.Error()))
			}
			return
		}
		if alreadyDone {
			logger.LogInfo(c.Request.Context(), common.LogText("Epay duplicate callback ignored trade_no=%s callback_type=%s client_ip=%s", verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP()))
		} else {
			logger.LogInfo(c.Request.Context(), common.LogText("Epay top-up succeeded trade_no=%s callback_type=%s client_ip=%s", verifyInfo.ServiceTradeNo, verifyInfo.Type, c.ClientIP()))
		}
	} else {
		logger.LogInfo(c.Request.Context(), common.LogText("Epay webhook ignored event trade_no=%s callback_type=%s trade_status=%s client_ip=%s verify_info=%q", verifyInfo.ServiceTradeNo, verifyInfo.Type, verifyInfo.TradeStatus, c.ClientIP(), common.GetJsonString(verifyInfo)))
	}
	if _, writeErr := c.Writer.Write([]byte("success")); writeErr != nil {
		logger.LogError(c.Request.Context(), common.LogText("Epay webhook failed to write response trade_no=%s client_ip=%s error=%q", verifyInfo.ServiceTradeNo, c.ClientIP(), writeErr.Error()))
	}
}

func RequestAmount(c *gin.Context) {
	var req AmountRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}

	if req.Amount < getMinTopup() {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getMinTopup()}))
		return
	}
	id := c.GetInt("id")
	if !topUpAmountInCNY() && rejectInvalidTopUpQuota(c, id, req.Amount) {
		return
	}
	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return
	}
	payMoney := topUpPayMoney(req.Amount, group)
	if payMoney <= 0.01 {
		paymentError(c, common.NewMessage("Payment amount is too low"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": strconv.FormatFloat(payMoney, 'f', 2, 64)})
}

func GetUserTopUps(c *gin.Context) {
	userId := c.GetInt("id")
	pageInfo := common.GetPageQuery(c)
	keyword := c.Query("keyword")

	var (
		topups []*model.TopUp
		total  int64
		err    error
	)
	if keyword != "" {
		topups, total, err = model.SearchUserTopUps(userId, keyword, pageInfo)
	} else {
		topups, total, err = model.GetUserTopUps(userId, pageInfo)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}

	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(topups)
	common.ApiSuccess(c, pageInfo)
}

// GetAllTopUps 管理员获取全平台充值记录
func GetAllTopUps(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	keyword := c.Query("keyword")

	var (
		topups []*model.TopUp
		total  int64
		err    error
	)
	if keyword != "" {
		topups, total, err = model.SearchAllTopUps(keyword, pageInfo)
	} else {
		topups, total, err = model.GetAllTopUps(pageInfo)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}

	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(topups)
	common.ApiSuccess(c, pageInfo)
}

type AdminCompleteTopupRequest struct {
	TradeNo string `json:"trade_no"`
}

// AdminCompleteTopUp 管理员补单接口
func AdminCompleteTopUp(c *gin.Context) {
	var req AdminCompleteTopupRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.TradeNo == "" {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}

	// 订单级互斥，防止并发补单
	LockOrder(req.TradeNo)
	defer UnlockOrder(req.TradeNo)

	if err := model.ManualCompleteTopUp(req.TradeNo, c.ClientIP()); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
