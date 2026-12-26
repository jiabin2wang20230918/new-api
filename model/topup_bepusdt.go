package model

import (
	"errors"
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// BepusdtCheckout is the BEpusdt create-transaction result kept on the order.
type BepusdtCheckout struct {
	ExternalTradeId string
	WalletAddress   string
	CryptoAmount    string
	ExpireAt        int64
}

// SaveBepusdtCheckout stores the checkout details on a pending order.
func SaveBepusdtCheckout(tradeNo string, checkout BepusdtCheckout) error {
	return DB.Model(&TopUp{}).
		Where("trade_no = ? AND payment_provider = ? AND status = ?", tradeNo, PaymentProviderBepusdt, common.TopUpStatusPending).
		Updates(map[string]any{
			"external_trade_id": checkout.ExternalTradeId,
			"wallet_address":    checkout.WalletAddress,
			"crypto_amount":     checkout.CryptoAmount,
			"expire_at":         checkout.ExpireAt,
		}).Error
}

// RechargeBepusdt credits a paid BEpusdt order. The order row lock, the status
// check and the quota increment share one transaction, so duplicate or
// concurrent paid notifications credit at most once. alreadyDone reports an
// order that an earlier notification already completed.
//
// An order this system marked expired is still credited: BEpusdt only
// reports status 2 after it has seen the exact transfer on chain.
func RechargeBepusdt(tradeNo string, externalTradeId string, paidAmount decimal.Decimal, callerIp string) (alreadyDone bool, err error) {
	if tradeNo == "" {
		return false, errors.New("payment order number not provided")
	}

	var quotaToAdd int
	topUp := &TopUp{}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("trade_no = ?", tradeNo).First(topUp).Error; err != nil {
			return ErrTopUpNotFound
		}
		if topUp.PaymentProvider != PaymentProviderBepusdt {
			return ErrPaymentMethodMismatch
		}
		if topUp.ExternalTradeId != "" && externalTradeId != "" && topUp.ExternalTradeId != externalTradeId {
			return ErrPaymentChannelMismatch
		}
		if topUp.Status == common.TopUpStatusSuccess {
			alreadyDone = true
			return nil
		}
		if topUp.Status != common.TopUpStatusPending && topUp.Status != common.TopUpStatusExpired {
			return ErrTopUpStatusInvalid
		}
		if !paidAmountMatches(topUp.ExpectedPaidAmount(), paidAmount) {
			return ErrPaymentAmountMismatch
		}
		var quotaErr error
		quotaToAdd, quotaErr = common.WalletQuotaFromDecimalStrict(
			decimal.NewFromInt(topUp.Amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
		)
		if quotaErr != nil || quotaToAdd <= 0 {
			return ErrInvalidTopUpQuota
		}
		// The conditional update is a second guard next to the row lock, which
		// SQLite does not take.
		result := tx.Model(&TopUp{}).
			Where("id = ? AND status = ?", topUp.Id, topUp.Status).
			Updates(map[string]any{"status": common.TopUpStatusSuccess, "complete_time": common.GetTimestamp()})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			alreadyDone = true
			return nil
		}
		return creditTopUpQuota(tx, topUp.UserId, quotaToAdd, nil)
	})
	if err != nil {
		if !isExpectedTopUpCallbackError(err) {
			common.SysError(common.LogText("bepusdt topup failed: %s", err.Error()))
		}
		return false, err
	}
	if alreadyDone {
		return true, nil
	}
	syncCreditUserQuotaCache(topUp.UserId, quotaToAdd, common.LogText("bepusdt topup"))
	RecordTopupLog(topUp.UserId, common.NewMessage("{{provider}} top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"provider": "BEpusdt", "quota": logger.FormatQuota(quotaToAdd), "amount": fmt.Sprintf("%.2f", topUp.ExpectedPaidAmount())}), callerIp, topUp.PaymentMethod, PaymentProviderBepusdt)
	return false, nil
}

// ExpireBepusdtTopUp marks a still pending BEpusdt order expired. Orders that
// already left pending are left unchanged.
func ExpireBepusdtTopUp(tradeNo string) error {
	err := UpdatePendingTopUpStatus(tradeNo, PaymentProviderBepusdt, common.TopUpStatusExpired)
	if errors.Is(err, ErrTopUpStatusInvalid) {
		return nil
	}
	return err
}
