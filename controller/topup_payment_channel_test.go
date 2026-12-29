package controller

import (
	"crypto/md5"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// setupPaymentChannelTest opens a migrated database (SQLite by default, or
// TEST_PAYMENT_SQL_DSN for MySQL/PostgreSQL), confirms payment compliance and
// prices 1 USD at 1 CNY so the base CNY amount equals the requested amount.
// It returns the id of a user with zero quota.
func setupPaymentChannelTest(t *testing.T) int {
	t.Helper()
	confirmPaymentComplianceForTest(t)
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousType, previousLogType := common.MainDatabaseType(), common.LogDatabaseType()
	previousMaster, previousCache, previousRedis, previousSQLite := common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled, common.SQLitePath
	previousOptionMap := common.OptionMap
	previousQuotaPerUnit, previousPrice := common.QuotaPerUnit, operation_setting.Price
	previousMinTopUp := operation_setting.MinTopUp
	previousDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	previousServerAddress := system_setting.ServerAddress
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousType, previousLogType)
		common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled, common.SQLitePath = previousMaster, previousCache, previousRedis, previousSQLite
		common.OptionMap = previousOptionMap
		common.QuotaPerUnit, operation_setting.Price = previousQuotaPerUnit, previousPrice
		operation_setting.MinTopUp = previousMinTopUp
		operation_setting.GetGeneralSetting().QuotaDisplayType = previousDisplayType
		system_setting.ServerAddress = previousServerAddress
		require.NoError(t, operation_setting.UpdateEpayChannelsByJSON(""))
		require.NoError(t, operation_setting.UpdateBepusdtSettingByJSON(""))
	})
	t.Setenv("SQL_DSN", os.Getenv("TEST_PAYMENT_SQL_DSN"))
	t.Setenv("LOG_SQL_DSN", "")
	// model.InitDB only runs migrateDB on the master node; a non-master node
	// would leave the fresh database without top_ups, options, or users.
	common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled = true, false, false
	common.SQLitePath = filepath.Join(t.TempDir(), "payment.db")
	require.NoError(t, model.InitDB())
	sqlDB, err := model.DB.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
	model.LOG_DB = model.DB
	common.SetLogDatabaseType(common.MainDatabaseType())
	require.NoError(t, model.DB.AutoMigrate(&model.Log{}, &model.AuditLog{}))
	for _, table := range []any{&model.TopUp{}, &model.Option{}, &model.Log{}} {
		require.NoError(t, model.DB.Where("1 = 1").Delete(table).Error)
	}

	common.OptionMap = map[string]string{}
	common.QuotaPerUnit = 500000
	operation_setting.Price = 1
	operation_setting.MinTopUp = 1
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	system_setting.ServerAddress = "https://dashboard.example.com"

	user := &model.User{Username: fmt.Sprintf("pay-%d", len(t.Name())), Status: common.UserStatusEnabled, Group: "default"}
	require.NoError(t, model.DB.Create(user).Error)
	t.Cleanup(func() { model.DB.Unscoped().Delete(user) })
	return user.Id
}

func paymentChannelTestUserQuota(t *testing.T, userId int) int {
	t.Helper()
	var user model.User
	require.NoError(t, model.DB.Select("quota").Where("id = ?", userId).First(&user).Error)
	return user.Quota
}

func performPaymentChannelRequest(handler gin.HandlerFunc, method, target string, body string, userId int) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(method, target, strings.NewReader(body))
	ctx.Request.Header.Set("Content-Type", "application/json")
	ctx.Set("id", userId)
	handler(ctx)
	return recorder
}

func TestPaymentChannelFeeAndRange(t *testing.T) {
	// The buyer pays the amount; a customer surcharge is deducted from the credit.
	cases := []struct {
		name       string
		limits     operation_setting.PaymentChannelLimits
		pay        float64
		wantFee    float64
		wantCredit float64
	}{
		{"2% customer surcharge on 2000 credits 1960", operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 2}, 2000, 40, 1960},
		{"customer surcharge rounds to cents", operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 5.5, FixedFee: 0.3}, 103.5, 5.99, 97.51},
		{"customer surcharge rounds half up", operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 3}, 0.5, 0.02, 0.48},
		{"merchant absorbs the fee", operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyMerchantAbsorb, FeeRate: 3, FixedFee: 1}, 100, 0, 100},
		{"empty policy behaves as merchant absorb", operation_setting.PaymentChannelLimits{FeeRate: 3}, 100, 0, 100},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fee, credit := tc.limits.Fee(tc.pay)
			assert.Equal(t, tc.wantFee, fee)
			assert.Equal(t, tc.wantCredit, credit)
		})
	}

	ranged := operation_setting.PaymentChannelLimits{MinAmount: 10, MaxAmount: 500}
	assert.False(t, ranged.AmountInRange(9.99))
	assert.True(t, ranged.AmountInRange(10))
	assert.True(t, ranged.AmountInRange(500))
	assert.False(t, ranged.AmountInRange(500.01))
	assert.True(t, operation_setting.PaymentChannelLimits{}.AmountInRange(1_000_000))

	err := operation_setting.ValidateEpayChannels([]operation_setting.EpayChannel{
		{Id: "wx", Name: "WeChat", ChannelType: "wxpay", PaymentChannelLimits: operation_setting.PaymentChannelLimits{MinAmount: 50, MaxAmount: 10}},
	})
	require.EqualError(t, err, "Payment channel minimum amount cannot exceed the maximum amount")
}

func TestPaymentChannelSettingsMaskAndPreserveSecrets(t *testing.T) {
	setupPaymentChannelTest(t)

	save := func(body string) *httptest.ResponseRecorder {
		return performPaymentChannelRequest(UpdatePaymentChannelSettings, http.MethodPut, "/api/option/payment_channels", body, 1)
	}
	first := save(`{
		"epay_channels": [{"id":"wx-1","name":"WeChat 1","channel_type":"wxpay","enabled":true,"pay_address":"https://pay.example.com","epay_id":"1001","epay_key":"channel-secret-1"}],
		"bepusdt": {"enabled":true,"api_url":"http://bepusdt:8080","api_token":"bepusdt-secret","channels":[{"id":"usdt-trc20","name":"USDT TRC20","trade_type":"usdt.trc20","enabled":true}]}
	}`)
	require.Equal(t, http.StatusOK, first.Code, first.Body.String())
	assert.NotContains(t, first.Body.String(), "channel-secret-1")
	assert.NotContains(t, first.Body.String(), "bepusdt-secret")
	assert.Contains(t, first.Body.String(), `"epay_key_configured":true`)
	assert.Contains(t, first.Body.String(), `"api_token_configured":true`)

	// The masked form submits empty secrets; the stored ones must survive.
	second := save(`{
		"epay_channels": [{"id":"wx-1","name":"WeChat renamed","channel_type":"wxpay","enabled":true,"pay_address":"https://pay.example.com","epay_id":"1001","epay_key":""}],
		"bepusdt": {"enabled":true,"api_url":"http://bepusdt:8080","api_token":"","channels":[{"id":"usdt-trc20","name":"USDT TRC20","trade_type":"usdt.trc20","enabled":true}]}
	}`)
	require.Equal(t, http.StatusOK, second.Code, second.Body.String())
	channel, ok := operation_setting.FindEpayChannel("wx-1")
	require.True(t, ok)
	assert.Equal(t, "WeChat renamed", channel.Name)
	assert.Equal(t, "channel-secret-1", channel.EpayKey)
	assert.Equal(t, "bepusdt-secret", operation_setting.GetBepusdtSetting().ApiToken)

	// The stored option survives a reload from the database.
	require.NoError(t, operation_setting.UpdateEpayChannelsByJSON(""))
	require.NoError(t, model.LoadOptionsFromDatabase())
	channel, ok = operation_setting.FindEpayChannel("wx-1")
	require.True(t, ok)
	assert.Equal(t, "channel-secret-1", channel.EpayKey)

	// Neither the generic option API nor the user top-up info leaks them.
	options := performPaymentChannelRequest(GetOptions, http.MethodGet, "/api/option/", "", 1)
	assert.NotContains(t, options.Body.String(), "channel-secret-1")
	assert.NotContains(t, options.Body.String(), "bepusdt-secret")
	rejected := performPaymentChannelRequest(UpdateOption, http.MethodPut, "/api/option/", `{"key":"EpayChannels","value":"[]"}`, 1)
	assert.Contains(t, rejected.Body.String(), "Payment channels cannot be changed through the general settings API")
	info := performPaymentChannelRequest(GetTopUpInfo, http.MethodGet, "/api/user/topup/info", "", 1)
	for _, secret := range []string{"channel-secret-1", "bepusdt-secret", "pay.example.com", "1001", "bepusdt:8080"} {
		assert.NotContains(t, info.Body.String(), secret)
	}
	assert.Contains(t, info.Body.String(), `"id":"wx-1"`)
	assert.Contains(t, info.Body.String(), `"trade_type":"usdt.trc20"`)

	// An enabled channel without any stored key is rejected.
	invalid := save(`{"epay_channels":[{"id":"ali-1","name":"Alipay","channel_type":"alipay","enabled":true,"pay_address":"https://pay.example.com","epay_id":"1002"}],"bepusdt":{"channels":[]}}`)
	assert.Contains(t, invalid.Body.String(), "needs a gateway URL, merchant ID, and merchant key")
}

func configureEpayChannelsForTest(t *testing.T) {
	t.Helper()
	channels := []operation_setting.EpayChannel{
		{Id: "wx-1", Name: "WeChat 1", ChannelType: "wxpay", Enabled: true, PayAddress: "https://pay-one.example.com", EpayId: "1001", EpayKey: "key-one",
			PaymentChannelLimits: operation_setting.PaymentChannelLimits{MinAmount: 10, MaxAmount: 500, FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 3, FixedFee: 0.5}},
		{Id: "ali-2", Name: "Alipay 2", ChannelType: "alipay", Enabled: true, PayAddress: "https://pay-two.example.com", EpayId: "2002", EpayKey: "key-two",
			PaymentChannelLimits: operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyMerchantAbsorb, FeeRate: 3}},
	}
	value, err := common.Marshal(channels)
	require.NoError(t, err)
	require.NoError(t, operation_setting.UpdateEpayChannelsByJSON(string(value)))
}

func signedEpayCallback(t *testing.T, key, pid, tradeNo, money string) url.Values {
	t.Helper()
	client, err := epay.NewClient(&epay.Config{PartnerID: pid, Key: key}, "https://pay.example.com")
	require.NoError(t, err)
	signed, err := client.SignParams(map[string]string{
		"pid": pid, "type": "wxpay", "money": money, "name": "TUC100",
		"out_trade_no": tradeNo, "trade_no": "GW" + tradeNo, "trade_status": epay.StatusTradeSuccess,
	})
	require.NoError(t, err)
	values := url.Values{}
	for k, v := range signed {
		values.Set(k, v)
	}
	return values
}

func sendEpayCallback(values url.Values) string {
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/user/epay/notify", strings.NewReader(values.Encode()))
	ctx.Request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	EpayNotify(ctx)
	return recorder.Body.String()
}

func TestEpayChannelOrderSignsAndSettlesWithItsOwnKey(t *testing.T) {
	userId := setupPaymentChannelTest(t)
	configureEpayChannelsForTest(t)

	t.Run("rejects an amount outside the channel range", func(t *testing.T) {
		recorder := performPaymentChannelRequest(RequestEpay, http.MethodPost, "/api/user/pay", `{"amount":5,"channel_id":"wx-1"}`, userId)
		assert.Contains(t, recorder.Body.String(), "outside the range supported by this payment channel")
	})
	t.Run("rejects an unknown channel", func(t *testing.T) {
		recorder := performPaymentChannelRequest(RequestEpay, http.MethodPost, "/api/user/pay", `{"amount":100,"channel_id":"missing"}`, userId)
		assert.Contains(t, recorder.Body.String(), "Payment channel is unavailable")
	})

	recorder := performPaymentChannelRequest(RequestEpay, http.MethodPost, "/api/user/pay", `{"amount":100,"channel_id":"wx-1"}`, userId)
	require.Equal(t, http.StatusOK, recorder.Code)
	var response struct {
		Message string            `json:"message"`
		Data    map[string]string `json:"data"`
		Url     string            `json:"url"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
	require.Equal(t, "success", response.Message, recorder.Body.String())
	assert.True(t, strings.HasPrefix(response.Url, "https://pay-one.example.com/"), response.Url)
	assert.Equal(t, "1001", response.Data["pid"])
	assert.Equal(t, "wxpay", response.Data["type"])
	// The buyer pays the amount; the 3% + 0.50 fee is deducted from the credit.
	assert.Equal(t, "100.00", response.Data["money"])
	signer, err := epay.NewClient(&epay.Config{PartnerID: "1001", Key: "key-one"}, "https://pay-one.example.com")
	require.NoError(t, err)
	verified, err := signer.Verify(response.Data)
	require.NoError(t, err)
	assert.True(t, verified.VerifyStatus, "the order must be signed with the channel key")

	tradeNo := response.Data["out_trade_no"]
	order := model.GetTopUpByTradeNo(tradeNo)
	require.NotNil(t, order)
	assert.Equal(t, "wx-1", order.ChannelId)
	assert.Equal(t, int64(97), order.Amount, "96.5 credited units, rounded for order lists")
	assert.Equal(t, 100.0, order.Money)
	assert.Equal(t, 3.5, order.FeeAmount)
	assert.Equal(t, 100.0, order.PayableAmount)
	assert.Equal(t, int64(96.5*500000), order.CreditedQuota)

	assert.Equal(t, "fail", sendEpayCallback(signedEpayCallback(t, "key-two", "1001", tradeNo, "100.00")), "another channel's key must not verify")
	assert.Equal(t, "fail", sendEpayCallback(signedEpayCallback(t, "key-one", "1001", tradeNo, "103.50")), "the fee is not added to the payment")
	assert.Zero(t, paymentChannelTestUserQuota(t, userId))

	// Duplicate concurrent callbacks credit the amount after the fee exactly once.
	paidCallback := signedEpayCallback(t, "key-one", "1001", tradeNo, "100.00")
	var wg sync.WaitGroup
	results := make([]string, 4)
	for i := range results {
		wg.Go(func() {
			results[i] = sendEpayCallback(paidCallback)
		})
	}
	wg.Wait()
	assert.Equal(t, []string{"success", "success", "success", "success"}, results)
	assert.Equal(t, int(96.5*500000), paymentChannelTestUserQuota(t, userId))
	assert.Equal(t, common.TopUpStatusSuccess, model.GetTopUpByTradeNo(tradeNo).Status)
}

// An order created before credited_quota existed credits Amount × QuotaPerUnit.
func TestEpayLegacyOrderStillSettlesWithLegacyKey(t *testing.T) {
	userId := setupPaymentChannelTest(t)
	configureEpayChannelsForTest(t)
	originalAddress, originalId, originalKey, originalMethods := operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey, operation_setting.PayMethods
	originalSignType := operation_setting.GetPaymentSetting().EpaySignType
	t.Cleanup(func() {
		operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey, operation_setting.PayMethods = originalAddress, originalId, originalKey, originalMethods
		operation_setting.GetPaymentSetting().EpaySignType = originalSignType
	})
	operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = "https://legacy.example.com", "9009", "legacy-key"
	operation_setting.PayMethods = []map[string]string{{"type": "alipay", "name": "Alipay"}}
	operation_setting.GetPaymentSetting().EpaySignType = operation_setting.EpaySignTypeMD5

	require.NoError(t, (&model.TopUp{
		UserId: userId, Amount: 2, Money: 2, TradeNo: "LEGACY-ORDER", PaymentMethod: "alipay",
		PaymentProvider: model.PaymentProviderEpay, CreateTime: common.GetTimestamp(), Status: common.TopUpStatusPending,
	}).Insert())

	assert.Equal(t, "fail", sendEpayCallback(signedEpayCallback(t, "key-one", "9009", "LEGACY-ORDER", "2.00")), "a channel key cannot settle a legacy order")
	assert.Equal(t, "success", sendEpayCallback(signedEpayCallback(t, "legacy-key", "9009", "LEGACY-ORDER", "2.00")))
	assert.Equal(t, 2*500000, paymentChannelTestUserQuota(t, userId))
}

func TestEpusdtSignMatchesBepusdt(t *testing.T) {
	md5Hex := func(s string) string { return fmt.Sprintf("%x", md5.Sum([]byte(s))) }
	params := map[string]any{
		"order_id":     "20250120001",
		"amount":       103.5,
		"trade_type":   "usdt.trc20",
		"notify_url":   "https://example.com/notify",
		"redirect_url": "",
		"memo":         nil,
		"status":       float64(2),
		"signature":    "ignored",
		"Zeta":         "upper case sorts first",
	}
	want := md5Hex("Zeta=upper case sorts first&amount=103.5&notify_url=https://example.com/notify&order_id=20250120001&status=2&trade_type=usdt.trc20" + "token-123")
	assert.Equal(t, want, service.EpusdtSign(params, "token-123"))
	assert.Equal(t, md5Hex("amount=100token"), service.EpusdtSign(map[string]any{"amount": float64(100)}, "token"))

	params["signature"] = want
	assert.True(t, service.VerifyEpusdtSignature(params, "token-123"))
	params["amount"] = 103.6
	assert.False(t, service.VerifyEpusdtSignature(params, "token-123"))
}

// newBepusdtServerForTest fakes BEpusdt's create-transaction endpoint and
// checks each request signature with the API token.
func newBepusdtServerForTest(t *testing.T, token string, amountJSON string) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, service.BepusdtCreateTransactionPath, r.URL.Path)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		var payload map[string]any
		require.NoError(t, common.Unmarshal(body, &payload))
		if !service.VerifyEpusdtSignature(payload, token) {
			_, _ = w.Write([]byte(`{"status_code":400,"message":"签名错误"}`))
			return
		}
		assert.Equal(t, "CNY", payload["fiat"])
		assert.Equal(t, "usdt.trc20", payload["trade_type"])
		assert.Equal(t, "https://dashboard.example.com/api/user/bepusdt/notify", payload["notify_url"])
		_, _ = fmt.Fprintf(w, `{"status_code":200,"message":"success","data":{"fiat":"CNY","trade_id":"trade-%s","order_id":%q,"amount":%v,"actual_amount":%s,"token":"TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t","expiration_time":1200,"status":1,"payment_url":"https://pay.example.com/pay/x"}}`,
			payload["order_id"], payload["order_id"], payload["amount"], amountJSON)
	}))
	t.Cleanup(server.Close)
	return server
}

func configureBepusdtForTest(t *testing.T, apiUrl string, token string) {
	t.Helper()
	setting := operation_setting.BepusdtSetting{
		Enabled: true, ApiUrl: apiUrl, ApiToken: token,
		Channels: []operation_setting.BepusdtChannel{
			{Id: "usdt-trc20", Name: "USDT TRC20", TradeType: operation_setting.BepusdtTradeTypeTRC20, Enabled: true,
				PaymentChannelLimits: operation_setting.PaymentChannelLimits{MinAmount: 10, FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 1}},
		},
	}
	value, err := common.Marshal(setting)
	require.NoError(t, err)
	require.NoError(t, operation_setting.UpdateBepusdtSettingByJSON(string(value)))
}

func TestCreateBepusdtTransactionParsesStringAndNumberAmounts(t *testing.T) {
	for _, amountJSON := range []string{`"14.25"`, `14.25`} {
		server := newBepusdtServerForTest(t, "token", amountJSON)
		transaction, err := service.CreateBepusdtTransaction(t.Context(), server.URL+"/", "token", service.BepusdtCreateRequest{
			OrderId: "ORDER-1", Amount: 101, TradeType: "usdt.trc20",
			NotifyUrl: "https://dashboard.example.com/api/user/bepusdt/notify", RedirectUrl: "https://dashboard.example.com/wallet",
		})
		require.NoError(t, err, amountJSON)
		assert.Equal(t, "14.25", transaction.ActualAmount)
		assert.Equal(t, "101", transaction.Amount)
		assert.Equal(t, "trade-ORDER-1", transaction.TradeId)
		assert.Equal(t, int64(1200), transaction.ExpirationTime)
	}
	server := newBepusdtServerForTest(t, "server-token", `"1"`)
	_, err := service.CreateBepusdtTransaction(t.Context(), server.URL, "wrong-token", service.BepusdtCreateRequest{OrderId: "ORDER-2", Amount: 1, TradeType: "usdt.trc20"})
	require.ErrorContains(t, err, "status_code=400")
}

func signedBepusdtNotification(t *testing.T, token string, fields map[string]any) string {
	t.Helper()
	fields["signature"] = service.EpusdtSign(fields, token)
	body, err := common.Marshal(fields)
	require.NoError(t, err)
	return string(body)
}

func TestBepusdtOrderAndNotifications(t *testing.T) {
	userId := setupPaymentChannelTest(t)
	const token = "bepusdt-token"
	server := newBepusdtServerForTest(t, token, `"14.25"`)
	configureBepusdtForTest(t, server.URL, token)

	recorder := performPaymentChannelRequest(RequestBepusdtPay, http.MethodPost, "/api/user/bepusdt/pay", `{"amount":5,"channel_id":"usdt-trc20"}`, userId)
	assert.Contains(t, recorder.Body.String(), "outside the range supported by this payment channel")

	recorder = performPaymentChannelRequest(RequestBepusdtPay, http.MethodPost, "/api/user/bepusdt/pay", `{"amount":100,"channel_id":"usdt-trc20"}`, userId)
	var created struct {
		Message string `json:"message"`
		Data    struct {
			TradeNo          string  `json:"trade_no"`
			BepusdtTradeId   string  `json:"bepusdt_trade_id"`
			WalletAddress    string  `json:"wallet_address"`
			ActualUsdtAmount string  `json:"actual_usdt_amount"`
			PayableCny       float64 `json:"payable_cny"`
			CreditCny        float64 `json:"credit_cny"`
			FeeCny           float64 `json:"fee_cny"`
			ExpireAt         int64   `json:"expire_at"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &created), recorder.Body.String())
	require.Equal(t, "success", created.Message, recorder.Body.String())
	assert.Equal(t, 100.0, created.Data.PayableCny)
	assert.Equal(t, 99.0, created.Data.CreditCny)
	assert.Equal(t, 1.0, created.Data.FeeCny)
	assert.Equal(t, "14.25", created.Data.ActualUsdtAmount)
	assert.Equal(t, "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", created.Data.WalletAddress)
	assert.Greater(t, created.Data.ExpireAt, common.GetTimestamp())
	tradeNo := created.Data.TradeNo
	order := model.GetTopUpByTradeNo(tradeNo)
	require.NotNil(t, order)
	assert.Equal(t, "trade-"+tradeNo, order.ExternalTradeId)
	assert.Equal(t, "14.25", order.CryptoAmount)
	assert.Equal(t, model.PaymentProviderBepusdt, order.PaymentProvider)

	status := performPaymentChannelRequest(GetTopUpStatus, http.MethodGet, "/api/user/topup/status?trade_no="+tradeNo, "", userId)
	assert.Contains(t, status.Body.String(), `"status":"pending"`)
	foreign := performPaymentChannelRequest(GetTopUpStatus, http.MethodGet, "/api/user/topup/status?trade_no="+tradeNo, "", userId+1000)
	assert.Contains(t, foreign.Body.String(), "Top-up order does not exist")

	notify := func(body string) (int, string) {
		recorder := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(recorder)
		ctx.Request = httptest.NewRequest(http.MethodPost, "/api/user/bepusdt/notify", strings.NewReader(body))
		ctx.Request.Header.Set("Content-Type", "application/json")
		BepusdtNotify(ctx)
		return recorder.Code, recorder.Body.String()
	}
	notification := func(status int, amount any) map[string]any {
		return map[string]any{
			"trade_id": "trade-" + tradeNo, "order_id": tradeNo, "amount": amount, "actual_amount": "14.25",
			"token": "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", "block_transaction_id": "0xabc", "status": status,
		}
	}

	code, body := notify(signedBepusdtNotification(t, "wrong-token", notification(service.BepusdtStatusPaid, 100)))
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, "fail", body)

	code, body = notify(signedBepusdtNotification(t, token, notification(service.BepusdtStatusWaiting, 100)))
	assert.Equal(t, http.StatusOK, code)
	assert.Equal(t, "ok", body)
	assert.Equal(t, common.TopUpStatusPending, model.GetTopUpByTradeNo(tradeNo).Status)

	code, _ = notify(signedBepusdtNotification(t, token, notification(service.BepusdtStatusPaid, 101)))
	assert.Equal(t, http.StatusBadRequest, code, "the fee is not added to the payment")
	assert.Zero(t, paymentChannelTestUserQuota(t, userId))

	paid := signedBepusdtNotification(t, token, notification(service.BepusdtStatusPaid, 100))
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			code, body := notify(paid)
			assert.Equal(t, http.StatusOK, code)
			assert.Equal(t, "ok", body)
		})
	}
	wg.Wait()
	assert.Equal(t, 99*500000, paymentChannelTestUserQuota(t, userId), "the 1% fee is deducted from the credit")
	assert.Equal(t, common.TopUpStatusSuccess, model.GetTopUpByTradeNo(tradeNo).Status)

	// An expiry notification never undoes a completed order.
	code, body = notify(signedBepusdtNotification(t, token, notification(service.BepusdtStatusExpired, 100)))
	assert.Equal(t, http.StatusOK, code)
	assert.Equal(t, "ok", body)
	assert.Equal(t, common.TopUpStatusSuccess, model.GetTopUpByTradeNo(tradeNo).Status)

	t.Run("expiry marks a pending order expired", func(t *testing.T) {
		require.NoError(t, (&model.TopUp{
			UserId: userId, Amount: 10, Money: 10, PayableAmount: 10, TradeNo: "BEPUSDT-EXPIRE", PaymentMethod: "usdt.trc20",
			PaymentProvider: model.PaymentProviderBepusdt, CreateTime: common.GetTimestamp(), Status: common.TopUpStatusPending,
		}).Insert())
		fields := notification(service.BepusdtStatusExpired, 10)
		fields["order_id"], fields["trade_id"] = "BEPUSDT-EXPIRE", ""
		code, body := notify(signedBepusdtNotification(t, token, fields))
		assert.Equal(t, http.StatusOK, code)
		assert.Equal(t, "ok", body)
		assert.Equal(t, common.TopUpStatusExpired, model.GetTopUpByTradeNo("BEPUSDT-EXPIRE").Status)
	})
}

func TestBepusdtPaidAmountAcceptsNumberOrString(t *testing.T) {
	for _, value := range []any{101.0, "101.00", " 101 "} {
		amount, err := bepusdtPaidAmount(value)
		require.NoError(t, err)
		assert.True(t, amount.Equal(decimal.NewFromInt(101)), "%v", value)
	}
	_, err := bepusdtPaidAmount(nil)
	require.Error(t, err)
}

// TestEpaySingleOrderLimit covers the 2000 CNY cap on one Epay order: the
// money sent to the gateway may equal but not exceed it. A channel fee is
// deducted from the credit, so it never pushes the payment over the cap.
func TestEpaySingleOrderLimit(t *testing.T) {
	userId := setupPaymentChannelTest(t)
	paymentSetting := operation_setting.GetPaymentSetting()
	originalAddress, originalId, originalKey, originalMethods := operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey, operation_setting.PayMethods
	originalSignType, originalOptions, originalDiscounts := paymentSetting.EpaySignType, paymentSetting.AmountOptions, paymentSetting.AmountDiscount
	t.Cleanup(func() {
		operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey, operation_setting.PayMethods = originalAddress, originalId, originalKey, originalMethods
		paymentSetting.EpaySignType, paymentSetting.AmountOptions, paymentSetting.AmountDiscount = originalSignType, originalOptions, originalDiscounts
	})
	operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = "https://legacy.example.com", "9009", "legacy-key"
	operation_setting.PayMethods = []map[string]string{{"type": "alipay", "name": "Alipay", "min_topup": "20"}}
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeMD5

	// payMoney returns the money of a created order, or the error key.
	payMoney := func(t *testing.T, body string) (money string, tradeNo string, errorKey string) {
		t.Helper()
		recorder := performPaymentChannelRequest(RequestEpay, http.MethodPost, "/api/user/pay", body, userId)
		var response struct {
			Message    string `json:"message"`
			MessageKey string `json:"message_key"`
			Data       any    `json:"data"`
		}
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
		if response.Message != "success" {
			return "", "", response.MessageKey
		}
		params, ok := response.Data.(map[string]any)
		require.True(t, ok, recorder.Body.String())
		return fmt.Sprint(params["money"]), fmt.Sprint(params["out_trade_no"]), ""
	}
	type topUpInfo struct {
		AmountOptions   []int               `json:"amount_options"`
		MinTopUp        int64               `json:"min_topup"`
		TopUpAmountUnit string              `json:"topup_amount_unit"`
		Discount        map[string]float64  `json:"discount"`
		EpayMaxTopUp    int64               `json:"epay_max_topup"`
		EpayMaxPayMoney float64             `json:"epay_max_pay_money"`
		PayMethods      []map[string]string `json:"pay_methods"`
		PaymentChannels []struct {
			Id        string  `json:"id"`
			MaxAmount float64 `json:"max_amount"`
			FeePolicy string  `json:"fee_policy"`
			FeeRate   float64 `json:"fee_rate"`
		} `json:"payment_channels"`
	}
	getInfo := func(t *testing.T) topUpInfo {
		t.Helper()
		recorder := performPaymentChannelRequest(GetTopUpInfo, http.MethodGet, "/api/user/topup/info", "", userId)
		var response struct {
			Data topUpInfo `json:"data"`
		}
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
		return response.Data
	}
	setChannels := func(t *testing.T, channels ...operation_setting.EpayChannel) {
		t.Helper()
		value, err := common.Marshal(channels)
		require.NoError(t, err)
		require.NoError(t, operation_setting.UpdateEpayChannelsByJSON(string(value)))
	}
	const limitErrorKey = "A single payment cannot exceed ¥{{max}}"
	// The production channel: Alipay with a 2% customer surcharge.
	alipay := operation_setting.EpayChannel{Id: "ali-fee", Name: "Alipay", ChannelType: "alipay", Enabled: true,
		PayAddress: "https://pay-two.example.com", EpayId: "2002", EpayKey: "key-two",
		PaymentChannelLimits: operation_setting.PaymentChannelLimits{MinAmount: 20, MaxAmount: 2000,
			FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 2}}
	absorb := operation_setting.EpayChannel{Id: "wx-absorb", Name: "WeChat", ChannelType: "wxpay", Enabled: true,
		PayAddress: "https://pay-one.example.com", EpayId: "1001", EpayKey: "key-one",
		PaymentChannelLimits: operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyMerchantAbsorb, FeeRate: 5}}
	surcharge := absorb
	surcharge.Id, surcharge.PaymentChannelLimits = "wx-fee", operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FeeRate: 3, FixedFee: 0.5}

	t.Run("CNY display: amounts are the CNY paid", func(t *testing.T) {
		operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeCNY
		operation_setting.Price = 7.3
		paymentSetting.AmountOptions = []int{10, 20, 50, 100, 200, 500}
		paymentSetting.AmountDiscount = map[int]float64{100: 0.5}
		t.Cleanup(func() { require.NoError(t, operation_setting.UpdateEpayChannelsByJSON("")) })

		t.Run("legacy gateway charges the amount itself without a fee", func(t *testing.T) {
			for _, tc := range []struct {
				amount    int
				wantMoney string
			}{{100, "100.00"}, {2000, "2000.00"}, {2001, ""}} {
				money, tradeNo, errorKey := payMoney(t, fmt.Sprintf(`{"amount":%d,"payment_method":"alipay"}`, tc.amount))
				if tc.wantMoney == "" {
					assert.Equal(t, limitErrorKey, errorKey, "amount %d", tc.amount)
					continue
				}
				require.Equal(t, tc.wantMoney, money, "amount %d: %s", tc.amount, errorKey)
				order := model.GetTopUpByTradeNo(tradeNo)
				require.NotNil(t, order)
				assert.Zero(t, order.FeeAmount)
				// Stored discounts are keyed by currency units and do not apply.
				wantQuota := decimal.NewFromInt(int64(tc.amount)).Div(decimal.NewFromFloat(7.3)).Mul(decimal.NewFromInt(500000)).Round(0).IntPart()
				assert.Equal(t, wantQuota, order.CreditedQuota, "amount %d", tc.amount)
			}
		})

		t.Run("top-up info offers round CNY presets up to 2000", func(t *testing.T) {
			setChannels(t, alipay)
			info := getInfo(t)
			assert.Equal(t, []int{100, 200, 300, 500, 1000, 2000}, info.AmountOptions)
			assert.Equal(t, "CNY", info.TopUpAmountUnit)
			assert.Equal(t, int64(8), info.MinTopUp, "1 currency unit at 7.3 CNY, rounded up")
			assert.Empty(t, info.Discount)
			assert.Equal(t, int64(2000), info.EpayMaxTopUp)
			assert.Equal(t, 2000.0, info.EpayMaxPayMoney)
			require.Len(t, info.PaymentChannels, 1)
			assert.Equal(t, 2000.0, info.PaymentChannels[0].MaxAmount)
			assert.Equal(t, operation_setting.FeePolicyCustomerSurcharge, info.PaymentChannels[0].FeePolicy)
			assert.Equal(t, 2.0, info.PaymentChannels[0].FeeRate)
		})

		t.Run("2% channel: paying 2000 credits 1960 CNY of quota", func(t *testing.T) {
			setChannels(t, alipay, absorb)
			money, tradeNo, errorKey := payMoney(t, `{"amount":2000,"channel_id":"ali-fee"}`)
			require.Equal(t, "2000.00", money, errorKey)
			order := model.GetTopUpByTradeNo(tradeNo)
			require.NotNil(t, order)
			assert.Equal(t, 2000.0, order.Money)
			assert.Equal(t, 2000.0, order.PayableAmount)
			assert.Equal(t, 40.0, order.FeeAmount)
			// 1960 / 7.3 = 268.4931... currency units × 500000, rounded to a whole quota unit.
			assert.Equal(t, int64(134246575), order.CreditedQuota)
			assert.Equal(t, int64(268), order.Amount)

			before := paymentChannelTestUserQuota(t, userId)
			assert.Equal(t, "fail", sendEpayCallback(signedEpayCallback(t, "key-two", "2002", tradeNo, "2040.00")), "the fee is not added to the payment")
			assert.Equal(t, "success", sendEpayCallback(signedEpayCallback(t, "key-two", "2002", tradeNo, "2000.00")))
			assert.Equal(t, before+134246575, paymentChannelTestUserQuota(t, userId))

			_, _, errorKey = payMoney(t, `{"amount":2001,"channel_id":"ali-fee"}`)
			assert.Equal(t, "The top-up amount is outside the range supported by this payment channel", errorKey)
			money, _, errorKey = payMoney(t, `{"amount":2000,"channel_id":"wx-absorb"}`)
			assert.Equal(t, "2000.00", money, errorKey)
			_, _, errorKey = payMoney(t, `{"amount":2001,"channel_id":"wx-absorb"}`)
			assert.Equal(t, limitErrorKey, errorKey)
		})

		t.Run("an amount used up by the fee is rejected", func(t *testing.T) {
			fixedFee := surcharge
			fixedFee.PaymentChannelLimits = operation_setting.PaymentChannelLimits{FeePolicy: operation_setting.FeePolicyCustomerSurcharge, FixedFee: 10}
			setChannels(t, fixedFee)
			_, _, errorKey := payMoney(t, `{"amount":10,"channel_id":"wx-fee"}`)
			assert.Equal(t, "Payment amount is too low", errorKey)
		})
	})

	t.Run("USD display: amounts are currency units", func(t *testing.T) {
		operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
		t.Cleanup(func() { require.NoError(t, operation_setting.UpdateEpayChannelsByJSON("")) })

		t.Run("legacy Epay order money", func(t *testing.T) {
			cases := []struct {
				name      string
				price     float64
				discounts map[int]float64
				amount    int
				wantMoney string
			}{
				{"below the limit", 7.3, nil, 273, "1992.90"},
				{"just above the limit", 7.3, nil, 274, ""},
				{"preset that used to show 3650", 7.3, nil, 500, ""},
				{"exactly the limit", 8, nil, 250, "2000.00"},
				{"one unit above an exact limit", 8, nil, 251, ""},
				{"discount brings the money within the limit", 7.3, map[int]float64{300: 0.5}, 300, "1095.00"},
			}
			for _, tc := range cases {
				t.Run(tc.name, func(t *testing.T) {
					operation_setting.Price = tc.price
					paymentSetting.AmountDiscount = tc.discounts
					money, _, errorKey := payMoney(t, fmt.Sprintf(`{"amount":%d,"payment_method":"alipay"}`, tc.amount))
					if tc.wantMoney == "" {
						assert.Equal(t, limitErrorKey, errorKey)
						return
					}
					assert.Equal(t, tc.wantMoney, money, errorKey)
				})
			}
		})

		t.Run("top-up info replaces presets above the limit at runtime", func(t *testing.T) {
			operation_setting.Price = 7.3
			paymentSetting.AmountDiscount = map[int]float64{300: 0.5}
			cases := []struct {
				name        string
				options     []int
				wantOptions []int
			}{
				{"default presets", []int{10, 20, 50, 100, 200, 500}, []int{10, 20, 50, 100, 200, 273}},
				{"several stored presets above the limit collapse into one", []int{500, 1000, 100}, []int{273, 100}},
				{"a discounted preset within the limit stays", []int{300}, []int{300}},
			}
			for _, tc := range cases {
				t.Run(tc.name, func(t *testing.T) {
					paymentSetting.AmountOptions = tc.options
					info := getInfo(t)
					assert.Equal(t, tc.wantOptions, info.AmountOptions)
					assert.Empty(t, info.TopUpAmountUnit)
					assert.Equal(t, int64(273), info.EpayMaxTopUp)
					require.Len(t, info.PayMethods, 1)
					assert.Equal(t, "273", info.PayMethods[0]["max_topup"])
				})
			}
			assert.NotContains(t, operation_setting.PayMethods[0], "max_topup", "the global pay methods must stay untouched")
		})

		t.Run("a channel fee does not lower the limit", func(t *testing.T) {
			operation_setting.Price = 1
			paymentSetting.AmountDiscount = nil
			small := absorb
			small.Id, small.PaymentChannelLimits = "wx-small", operation_setting.PaymentChannelLimits{MaxAmount: 500}
			setChannels(t, absorb, surcharge, small)

			maxAmounts := map[string]float64{}
			for _, channel := range listPublicPaymentChannels() {
				maxAmounts[channel.Id] = channel.MaxAmount
			}
			assert.Equal(t, map[string]float64{"wx-absorb": 2000, "wx-fee": 2000, "wx-small": 500}, maxAmounts)

			money, tradeNo, errorKey := payMoney(t, `{"amount":2000,"channel_id":"wx-fee"}`)
			require.Equal(t, "2000.00", money, errorKey)
			// 2000 × 3% + 0.50 = 60.50 is deducted: 1939.50 of the 2000 units are credited.
			assert.Equal(t, int64(1939.5*500000), model.GetTopUpByTradeNo(tradeNo).CreditedQuota)
			_, _, errorKey = payMoney(t, `{"amount":2001,"channel_id":"wx-fee"}`)
			assert.Equal(t, limitErrorKey, errorKey)
		})
	})

	t.Run("subscription Epay order", func(t *testing.T) {
		cases := []struct {
			planId  int
			price   float64
			allowed bool
		}{
			{9801, 1999.99, true},
			{9802, 2000, true},
			{9803, 2000.01, false},
		}
		for _, tc := range cases {
			plan := &model.SubscriptionPlan{Id: tc.planId, Title: fmt.Sprintf("Plan %d", tc.planId), PriceAmount: tc.price, Enabled: true,
				DurationUnit: model.SubscriptionDurationMonth, DurationValue: 1, TotalAmount: 1000}
			require.NoError(t, model.DB.Create(plan).Error)
			recorder := performPaymentChannelRequest(SubscriptionRequestEpay, http.MethodPost, "/api/subscription/epay/pay",
				fmt.Sprintf(`{"plan_id":%d,"payment_method":"alipay"}`, tc.planId), userId)
			if tc.allowed {
				assert.Contains(t, recorder.Body.String(), `"message":"success"`, "price %v", tc.price)
			} else {
				assert.Contains(t, recorder.Body.String(), "A single payment cannot exceed ¥2000", "price %v", tc.price)
			}
		}
	})
}
