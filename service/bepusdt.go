package service

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/subtle"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"

	"github.com/shopspring/decimal"
)

// BEpusdt (github.com/v03413/bepusdt) Epusdt-compatible protocol.
const (
	BepusdtCreateTransactionPath = "/api/v1/order/create-transaction"
	BepusdtNotifyPath            = "/api/user/bepusdt/notify"

	BepusdtStatusWaiting = 1
	BepusdtStatusPaid    = 2
	BepusdtStatusExpired = 3
)

var bepusdtHTTPClient = &http.Client{Timeout: 15 * time.Second}

// EpusdtSign reproduces BEpusdt's utils.EpusdtSign: drop "signature" and nil
// or empty-string values, sort the keys by byte order, join k=v with "&"
// using fmt's %v, append the API token without a separator, and return the
// lowercase hex MD5.
func EpusdtSign(params map[string]any, apiToken string) string {
	keys := make([]string, 0, len(params))
	for key, value := range params {
		if key == "signature" || value == nil {
			continue
		}
		if text, ok := value.(string); ok && text == "" {
			continue
		}
		keys = append(keys, key)
	}
	slices.Sort(keys)
	var builder strings.Builder
	for i, key := range keys {
		if i > 0 {
			builder.WriteByte('&')
		}
		fmt.Fprintf(&builder, "%s=%v", key, params[key])
	}
	builder.WriteString(apiToken)
	return fmt.Sprintf("%x", md5.Sum([]byte(builder.String())))
}

// VerifyEpusdtSignature checks a notification decoded into a generic map, the
// same way BEpusdt built it, in constant time.
func VerifyEpusdtSignature(params map[string]any, apiToken string) bool {
	signature, ok := params["signature"].(string)
	if !ok || signature == "" || apiToken == "" {
		return false
	}
	expected := EpusdtSign(params, apiToken)
	return subtle.ConstantTimeCompare([]byte(strings.ToLower(signature)), []byte(expected)) == 1
}

type BepusdtCreateRequest struct {
	OrderId     string
	Amount      float64
	NotifyUrl   string
	RedirectUrl string
	TradeType   string
}

type BepusdtTransaction struct {
	TradeId        string
	OrderId        string
	Amount         string
	ActualAmount   string
	Token          string
	ExpirationTime int64
	PaymentUrl     string
}

type bepusdtCreateResponse struct {
	StatusCode int    `json:"status_code"`
	Message    string `json:"message"`
	Data       *struct {
		TradeId        string `json:"trade_id"`
		OrderId        string `json:"order_id"`
		Amount         any    `json:"amount"`
		ActualAmount   any    `json:"actual_amount"`
		Token          string `json:"token"`
		ExpirationTime int64  `json:"expiration_time"`
		PaymentUrl     string `json:"payment_url"`
	} `json:"data"`
}

// BepusdtAmountText renders a BEpusdt amount that may arrive as a JSON string
// or number.
func BepusdtAmountText(value any) string {
	switch typed := value.(type) {
	case string:
		return strings.TrimSpace(typed)
	case float64:
		return decimal.NewFromFloat(typed).String()
	case nil:
		return ""
	default:
		return fmt.Sprintf("%v", typed)
	}
}

// CreateBepusdtTransaction calls POST /api/v1/order/create-transaction.
func CreateBepusdtTransaction(ctx context.Context, apiUrl string, apiToken string, req BepusdtCreateRequest) (*BepusdtTransaction, error) {
	payload := map[string]any{
		"order_id":     req.OrderId,
		"amount":       req.Amount,
		"notify_url":   req.NotifyUrl,
		"redirect_url": req.RedirectUrl,
		"trade_type":   req.TradeType,
		"fiat":         "CNY",
	}
	payload["signature"] = EpusdtSign(payload, apiToken)
	body, err := common.Marshal(payload)
	if err != nil {
		return nil, err
	}
	endpoint := strings.TrimRight(strings.TrimSpace(apiUrl), "/") + BepusdtCreateTransactionPath
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	resp, err := bepusdtHTTPClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var parsed bepusdtCreateResponse
	if err := common.Unmarshal(respBody, &parsed); err != nil {
		return nil, fmt.Errorf("bepusdt returned HTTP %d with an unreadable body", resp.StatusCode)
	}
	if parsed.StatusCode != http.StatusOK || parsed.Data == nil {
		return nil, fmt.Errorf("bepusdt rejected the order: status_code=%d message=%q", parsed.StatusCode, parsed.Message)
	}
	data := parsed.Data
	if data.TradeId == "" || data.Token == "" {
		return nil, errors.New("bepusdt response is missing trade_id or token")
	}
	if data.OrderId != "" && data.OrderId != req.OrderId {
		return nil, fmt.Errorf("bepusdt response order_id %q does not match %q", data.OrderId, req.OrderId)
	}
	return &BepusdtTransaction{
		TradeId:        data.TradeId,
		OrderId:        data.OrderId,
		Amount:         BepusdtAmountText(data.Amount),
		ActualAmount:   BepusdtAmountText(data.ActualAmount),
		Token:          data.Token,
		ExpirationTime: data.ExpirationTime,
		PaymentUrl:     data.PaymentUrl,
	}, nil
}
