package controller

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

// bepusdtDefaultExpirationSeconds applies when BEpusdt omits expiration_time.
const bepusdtDefaultExpirationSeconds = 1200

type BepusdtPayRequest struct {
	Amount    int64  `json:"amount"`
	ChannelId string `json:"channel_id"`
}

func defaultBepusdtNotifyUrl() string {
	return strings.TrimRight(service.GetCallbackAddress(), "/") + service.BepusdtNotifyPath
}

func bepusdtNotifyUrl(setting operation_setting.BepusdtSetting) string {
	if setting.NotifyUrl != "" {
		return setting.NotifyUrl
	}
	return defaultBepusdtNotifyUrl()
}

func bepusdtChainName(tradeType string) string {
	switch tradeType {
	case operation_setting.BepusdtTradeTypeTRC20:
		return "TRON (TRC20)"
	case operation_setting.BepusdtTradeTypeBEP20:
		return "BSC (BEP20)"
	case operation_setting.BepusdtTradeTypeSolana:
		return "Solana"
	}
	return tradeType
}

// RequestBepusdtPay creates a BEpusdt USDT order and returns the transfer
// details the user needs to pay it.
func RequestBepusdtPay(c *gin.Context) {
	var req BepusdtPayRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}
	if !isBepusdtTopUpEnabled() {
		paymentError(c, common.NewMessage("Payment channel is unavailable"))
		return
	}
	bepusdt := operation_setting.GetBepusdtSetting()
	channel, ok := operation_setting.FindBepusdtChannel(req.ChannelId)
	if !ok || !channel.Enabled {
		paymentError(c, common.NewMessage("Payment channel is unavailable"))
		return
	}
	if req.Amount < getMinTopup() {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getMinTopup()}))
		return
	}
	id := c.GetInt("id")
	if rejectInvalidTopUpQuota(c, id, req.Amount) {
		return
	}
	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return
	}
	baseAmount := round2(getPayMoney(req.Amount, group))
	if baseAmount < 0.01 {
		paymentError(c, common.NewMessage("Payment amount is too low"))
		return
	}
	if !channel.AmountInRange(baseAmount) {
		paymentError(c, common.NewMessage("The top-up amount is outside the range supported by this payment channel"))
		return
	}
	feeAmount, payableAmount := channel.Fee(baseAmount)

	tradeNo := fmt.Sprintf("USR%dNO%s%d", id, common.GetRandomString(6), time.Now().Unix())
	topUp := &model.TopUp{
		UserId:          id,
		Amount:          topUpStoredAmount(req.Amount),
		Money:           baseAmount,
		TradeNo:         tradeNo,
		PaymentMethod:   channel.TradeType,
		PaymentProvider: model.PaymentProviderBepusdt,
		CreateTime:      time.Now().Unix(),
		Status:          common.TopUpStatusPending,
		ChannelId:       channel.Id,
		FeeAmount:       feeAmount,
		PayableAmount:   payableAmount,
		ChainType:       channel.TradeType,
	}
	if err := topUp.Insert(); err != nil {
		logger.LogError(c.Request.Context(), common.LogText("BEpusdt failed to create top-up order user_id=%d trade_no=%s error=%q", id, tradeNo, err.Error()))
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}

	transaction, err := service.CreateBepusdtTransaction(c.Request.Context(), bepusdt.ApiUrl, bepusdt.ApiToken, service.BepusdtCreateRequest{
		OrderId:     tradeNo,
		Amount:      payableAmount,
		NotifyUrl:   bepusdtNotifyUrl(bepusdt),
		RedirectUrl: paymentReturnPath("/wallet"),
		TradeType:   channel.TradeType,
	})
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("BEpusdt failed to start payment user_id=%d trade_no=%s trade_type=%s error=%q", id, tradeNo, channel.TradeType, err.Error()))
		if statusErr := model.UpdatePendingTopUpStatus(tradeNo, model.PaymentProviderBepusdt, common.TopUpStatusFailed); statusErr != nil {
			logger.LogError(c.Request.Context(), common.LogText("BEpusdt failed to mark order failed trade_no=%s error=%q", tradeNo, statusErr.Error()))
		}
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}
	expirationSeconds := transaction.ExpirationTime
	if expirationSeconds <= 0 {
		expirationSeconds = bepusdtDefaultExpirationSeconds
	}
	expireAt := time.Now().Unix() + expirationSeconds
	if err := model.SaveBepusdtCheckout(tradeNo, model.BepusdtCheckout{
		ExternalTradeId: transaction.TradeId,
		WalletAddress:   transaction.Token,
		CryptoAmount:    transaction.ActualAmount,
		ExpireAt:        expireAt,
	}); err != nil {
		logger.LogError(c.Request.Context(), common.LogText("BEpusdt failed to save checkout trade_no=%s error=%q", tradeNo, err.Error()))
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("BEpusdt top-up order created user_id=%d trade_no=%s trade_type=%s trade_id=%s payable=%.2f usdt=%s", id, tradeNo, channel.TradeType, transaction.TradeId, payableAmount, transaction.ActualAmount))
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": gin.H{
		"trade_no":           tradeNo,
		"bepusdt_trade_id":   transaction.TradeId,
		"wallet_address":     transaction.Token,
		"actual_usdt_amount": transaction.ActualAmount,
		"payable_cny":        payableAmount,
		"base_cny":           baseAmount,
		"fee_cny":            feeAmount,
		"chain_name":         bepusdtChainName(channel.TradeType),
		"trade_type":         channel.TradeType,
		"expiration_time":    expirationSeconds,
		"expire_at":          expireAt,
		"payment_url":        transaction.PaymentUrl,
	}})
}

// bepusdtPaidAmount reads the notification amount, a JSON number or string.
func bepusdtPaidAmount(value any) (decimal.Decimal, error) {
	switch typed := value.(type) {
	case float64:
		return decimal.NewFromFloat(typed), nil
	case string:
		return decimal.NewFromString(strings.TrimSpace(typed))
	}
	return decimal.Zero, errors.New("missing amount")
}

// BepusdtNotify handles BEpusdt's signed JSON notifications. Only a reply of
// "ok" stops BEpusdt from retrying.
func BepusdtNotify(c *gin.Context) {
	apiToken := operation_setting.GetBepusdtSetting().ApiToken
	if !isPaymentComplianceConfirmed() || apiToken == "" {
		logger.LogWarn(c.Request.Context(), common.LogText("BEpusdt webhook rejected reason=webhook_disabled client_ip=%s", c.ClientIP()))
		c.String(http.StatusForbidden, "fail")
		return
	}
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.String(http.StatusBadRequest, "fail")
		return
	}
	// Decode into a generic map exactly as BEpusdt signs it: numbers become
	// float64 and are formatted with %v.
	var params map[string]any
	if err := common.Unmarshal(body, &params); err != nil || params == nil {
		c.String(http.StatusBadRequest, "fail")
		return
	}
	if !service.VerifyEpusdtSignature(params, apiToken) {
		logger.LogWarn(c.Request.Context(), common.LogText("BEpusdt webhook signature verification failed client_ip=%s", c.ClientIP()))
		c.String(http.StatusForbidden, "fail")
		return
	}
	orderId, _ := params["order_id"].(string)
	tradeId, _ := params["trade_id"].(string)
	statusValue, _ := params["status"].(float64)
	status := int(statusValue)
	if orderId == "" {
		c.String(http.StatusBadRequest, "fail")
		return
	}

	switch status {
	case service.BepusdtStatusWaiting:
		c.String(http.StatusOK, "ok")
	case service.BepusdtStatusExpired:
		err := model.ExpireBepusdtTopUp(orderId)
		if err != nil && !errors.Is(err, model.ErrTopUpNotFound) && !errors.Is(err, model.ErrPaymentMethodMismatch) {
			logger.LogError(c.Request.Context(), common.LogText("BEpusdt failed to expire order trade_no=%s error=%q", orderId, err.Error()))
			c.String(http.StatusInternalServerError, "fail")
			return
		}
		c.String(http.StatusOK, "ok")
	case service.BepusdtStatusPaid:
		paidAmount, err := bepusdtPaidAmount(params["amount"])
		if err != nil {
			c.String(http.StatusBadRequest, "fail")
			return
		}
		LockOrder(orderId)
		defer UnlockOrder(orderId)
		alreadyDone, err := model.RechargeBepusdt(orderId, tradeId, paidAmount, c.ClientIP())
		if err != nil {
			txHash, _ := params["block_transaction_id"].(string)
			logger.LogWarn(c.Request.Context(), common.LogText("BEpusdt paid notification rejected trade_no=%s trade_id=%s tx=%s amount=%s error=%q", orderId, tradeId, txHash, paidAmount.String(), err.Error()))
			c.String(http.StatusBadRequest, "fail")
			return
		}
		if !alreadyDone {
			logger.LogInfo(c.Request.Context(), common.LogText("BEpusdt top-up succeeded trade_no=%s trade_id=%s", orderId, tradeId))
		}
		c.String(http.StatusOK, "ok")
	default:
		c.String(http.StatusBadRequest, "fail")
	}
}

// GetTopUpStatus lets a user poll one of their own top-up orders.
func GetTopUpStatus(c *gin.Context) {
	tradeNo := strings.TrimSpace(c.Query("trade_no"))
	topUp := model.GetTopUpByTradeNo(tradeNo)
	if tradeNo == "" || topUp == nil || topUp.UserId != c.GetInt("id") {
		common.ApiErrorT(c, "Top-up order does not exist")
		return
	}
	common.ApiSuccess(c, gin.H{
		"trade_no":         topUp.TradeNo,
		"status":           topUp.Status,
		"amount":           topUp.Amount,
		"money":            topUp.Money,
		"fee_amount":       topUp.FeeAmount,
		"payable_amount":   topUp.ExpectedPaidAmount(),
		"payment_method":   topUp.PaymentMethod,
		"payment_provider": topUp.PaymentProvider,
		"crypto_amount":    topUp.CryptoAmount,
		"expire_at":        topUp.ExpireAt,
		"create_time":      topUp.CreateTime,
		"complete_time":    topUp.CompleteTime,
	})
}
