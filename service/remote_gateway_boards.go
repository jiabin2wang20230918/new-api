package service

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// Gateway availability reported with the admin board list.
const (
	RemoteGatewayStatusOK           = "ok"
	RemoteGatewayStatusUnconfigured = "unconfigured"
	RemoteGatewayStatusUnreachable  = "unreachable"
)

// remoteGatewayBoardsTimeout bounds the whole lookup (including the
// /internal/status fallback) so the admin list never waits on a slow gateway.
const remoteGatewayBoardsTimeout = 3 * time.Second

// RemoteGatewayOnlineBoard is one board the gateway reports as connected.
// ConnectedAt is unix seconds (0 when the gateway did not say).
type RemoteGatewayOnlineBoard struct {
	BoardID        string `json:"board_id"`
	ConnectedAt    int64  `json:"connected_at"`
	RemoteAddr     string `json:"remote_addr"`
	ActiveSessions int    `json:"active_sessions"`
}

// gatewayBoardsPayload accepts both GET /internal/boards
// ({"boards":[{"board_id","connected_at","remote_addr","active_sessions"}]})
// and the older GET /internal/status
// ({"boards":[{"id","since"}],"sessions":[{"board"}]}).
type gatewayBoardsPayload struct {
	Boards []struct {
		BoardID        string     `json:"board_id"`
		ID             string     `json:"id"`
		ConnectedAt    *time.Time `json:"connected_at"`
		Since          *time.Time `json:"since"`
		RemoteAddr     string     `json:"remote_addr"`
		ActiveSessions *int       `json:"active_sessions"`
	} `json:"boards"`
	Sessions []struct {
		Board string `json:"board"`
	} `json:"sessions"`
}

// FetchRemoteGatewayOnlineBoards asks the session gateway which boards are
// connected right now. It never retries: on any failure (unset config,
// transport error, timeout, non-2xx including auth failures, bad JSON) the
// status says why and the board list is nil. When the gateway has no
// /internal/boards yet (404) it falls back to /internal/status.
func FetchRemoteGatewayOnlineBoards(ctx context.Context) (string, []RemoteGatewayOnlineBoard) {
	cfg := remoteGatewayInternalConfig.Load()
	if cfg == nil || cfg.URL == "" || cfg.Secret == "" {
		return RemoteGatewayStatusUnconfigured, nil
	}
	ctx, cancel := context.WithTimeout(ctx, remoteGatewayBoardsTimeout)
	defer cancel()
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: remoteGatewayBoardsTimeout}
	}
	base := strings.TrimRight(strings.TrimSpace(cfg.URL), "/")

	payload, status, err := getRemoteGatewayJSON(ctx, client, base+"/internal/boards", cfg.Secret)
	if err == nil && status == http.StatusNotFound {
		payload, status, err = getRemoteGatewayJSON(ctx, client, base+"/internal/status", cfg.Secret)
	}
	if err == nil && status/100 != 2 {
		err = fmt.Errorf("gateway answered HTTP %d", status)
	}
	if err != nil {
		common.SysError(common.LogText("remote gateway online boards lookup failed: %v", err))
		return RemoteGatewayStatusUnreachable, nil
	}

	sessionsByBoard := make(map[string]int, len(payload.Sessions))
	for _, session := range payload.Sessions {
		sessionsByBoard[session.Board]++
	}
	boards := make([]RemoteGatewayOnlineBoard, 0, len(payload.Boards))
	for _, entry := range payload.Boards {
		board := RemoteGatewayOnlineBoard{BoardID: entry.BoardID, RemoteAddr: entry.RemoteAddr}
		if board.BoardID == "" {
			board.BoardID = entry.ID
		}
		if board.BoardID == "" {
			continue
		}
		connectedAt := entry.ConnectedAt
		if connectedAt == nil {
			connectedAt = entry.Since
		}
		if connectedAt != nil && !connectedAt.IsZero() {
			board.ConnectedAt = connectedAt.Unix()
		}
		if entry.ActiveSessions != nil {
			board.ActiveSessions = *entry.ActiveSessions
		} else {
			board.ActiveSessions = sessionsByBoard[board.BoardID]
		}
		boards = append(boards, board)
	}
	return RemoteGatewayStatusOK, boards
}

// getRemoteGatewayJSON performs one authenticated GET. A non-2xx status is
// returned with a nil error so the caller can decide on the fallback.
func getRemoteGatewayJSON(ctx context.Context, client *http.Client, url, secret string) (gatewayBoardsPayload, int, error) {
	var payload gatewayBoardsPayload
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return payload, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return payload, 0, err
	}
	defer resp.Body.Close()
	body := io.LimitReader(resp.Body, 4<<20)
	if resp.StatusCode/100 != 2 {
		_, _ = io.Copy(io.Discard, body)
		return payload, resp.StatusCode, nil
	}
	if err := common.DecodeJson(body, &payload); err != nil {
		return payload, resp.StatusCode, fmt.Errorf("decode gateway response: %w", err)
	}
	return payload, resp.StatusCode, nil
}
