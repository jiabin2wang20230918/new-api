package service

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// The remote session gateway deletes the files a customer uploaded to a
// board only when TokenLink deletes the access token they were uploaded with.
// TokenLink tells the gateway through its internal API:
//
//	POST <REMOTE_GATEWAY_INTERNAL_URL>/internal/revoke
//	Authorization: Bearer <REMOTE_GATEWAY_INTERNAL_SECRET>
//	{"tok":"<access token id>"}
//
// The body carries ONLY "tok" (the decimal UserAccessToken id, the same value
// as the ticket's tok claim). Adding "sub" would make the gateway delete every
// upload of the user instead. Token expiry, quota exhaustion, user disable or
// delete and token status changes never call this.
//
//	REMOTE_GATEWAY_INTERNAL_URL     gateway internal API base URL, e.g. http://127.0.0.1:8091
//	REMOTE_GATEWAY_INTERNAL_SECRET  bearer secret of the gateway internal API
//
// When either is unset the notification is skipped (and logged); deleting the
// token still succeeds. Delivery is best effort and never fails the delete.
type RemoteGatewayInternalConfig struct {
	URL    string
	Secret string
	// Client is used for the request; nil means a client with a 5 second timeout.
	Client *http.Client
	// Attempts and Backoff control retries of a failed delivery (defaults 3, 1s).
	Attempts int
	Backoff  time.Duration
}

var remoteGatewayInternalConfig atomic.Pointer[RemoteGatewayInternalConfig]

// InitRemoteGatewayInternalConfig loads the gateway internal API settings from
// the environment.
func InitRemoteGatewayInternalConfig() {
	cfg := &RemoteGatewayInternalConfig{
		URL:    strings.TrimRight(strings.TrimSpace(os.Getenv("REMOTE_GATEWAY_INTERNAL_URL")), "/"),
		Secret: strings.TrimSpace(os.Getenv("REMOTE_GATEWAY_INTERNAL_SECRET")),
	}
	SetRemoteGatewayInternalConfig(cfg)
	if cfg.URL != "" && cfg.Secret != "" {
		common.SysLog(common.LogText("remote gateway token-delete notification enabled (url=%s)", cfg.URL))
	}
}

// SetRemoteGatewayInternalConfig replaces the configuration (nil disables).
func SetRemoteGatewayInternalConfig(cfg *RemoteGatewayInternalConfig) {
	if cfg == nil {
		remoteGatewayInternalConfig.Store(nil)
		return
	}
	clone := *cfg
	remoteGatewayInternalConfig.Store(&clone)
}

// NotifyRemoteAccessTokenDeleted asks the gateway, in the background, to
// delete the files uploaded with the access token tokenID. Call it only after
// the token was deleted successfully.
func NotifyRemoteAccessTokenDeleted(tokenID int) {
	if tokenID <= 0 {
		return
	}
	cfg := remoteGatewayInternalConfig.Load()
	if cfg == nil || cfg.URL == "" || cfg.Secret == "" {
		common.SysLog(common.LogText("remote gateway notification skipped for deleted access token %d: REMOTE_GATEWAY_INTERNAL_URL/SECRET not set", tokenID))
		return
	}
	go func() {
		if err := DeliverRemoteAccessTokenDeleted(context.Background(), cfg, tokenID); err != nil {
			common.SysError(common.LogText("remote gateway notification failed for deleted access token %d: %v", tokenID, err))
			return
		}
		common.SysLog(common.LogText("remote gateway notified: access token %d deleted", tokenID))
	}()
}

// DeliverRemoteAccessTokenDeleted posts {"tok":"<id>"} to /internal/revoke and
// waits for the answer, retrying transport errors and 5xx responses.
func DeliverRemoteAccessTokenDeleted(ctx context.Context, cfg *RemoteGatewayInternalConfig, tokenID int) error {
	body, err := common.Marshal(struct {
		Tok string `json:"tok"`
	}{Tok: strconv.Itoa(tokenID)})
	if err != nil {
		return err
	}
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	attempts, backoff := cfg.Attempts, cfg.Backoff
	if attempts <= 0 {
		attempts = 3
	}
	if backoff <= 0 {
		backoff = time.Second
	}
	url := strings.TrimRight(strings.TrimSpace(cfg.URL), "/") + "/internal/revoke"
	var lastErr error
	for attempt := range attempts {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(backoff * time.Duration(attempt)):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+cfg.Secret)
		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		_ = resp.Body.Close()
		if resp.StatusCode/100 == 2 {
			return nil
		}
		lastErr = fmt.Errorf("gateway answered HTTP %d", resp.StatusCode)
		if resp.StatusCode < 500 {
			return lastErr
		}
	}
	return lastErr
}
