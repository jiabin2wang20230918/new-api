package service

import (
	"crypto/ed25519"
	"errors"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/remoteticket"
)

// Remote session ticket configuration comes from the environment only, so the
// signing key never reaches the options table, the repository or the browser.
//
//	REMOTE_TICKET_PRIVATE_KEY       PEM "PRIVATE KEY" (PKCS#8) Ed25519 key; "\n" escapes are accepted
//	REMOTE_TICKET_PRIVATE_KEY_FILE  path to the same PEM file (used when the variable above is empty)
//	REMOTE_TICKET_ISSUER            iss claim, default "tokenlink"
//	REMOTE_TICKET_AUDIENCE          aud claim, default "tl-sessiongw"
//	REMOTE_GATEWAY_URL              client websocket URL returned to clients, e.g. wss://tokenlink.one/rt/v1/client
//	REMOTE_TICKET_TTL_SECONDS       ticket lifetime, 1-60, default 60
//	REMOTE_GATEWAY_INTERNAL_URL     gateway internal API base URL (token-delete notification, see remote_gateway_notify.go)
//	REMOTE_GATEWAY_INTERNAL_SECRET  bearer secret of the gateway internal API
const (
	RemoteTicketDefaultIssuer   = "tokenlink"
	RemoteTicketDefaultAudience = "tl-sessiongw"
	RemoteBoardAuto             = "auto"
)

var (
	ErrRemoteTicketNotConfigured = errors.New("remote session tickets are not configured")
	ErrRemoteBoardMismatch       = errors.New("requested board is not assigned to this user")
	ErrRemoteRuntimeInvalid      = errors.New("unknown remote session runtime")
)

// RemoteTicketConfig is the issuer configuration. A nil PrivateKey or empty
// GatewayURL means ticket issuance is disabled.
type RemoteTicketConfig struct {
	PrivateKey ed25519.PrivateKey
	Issuer     string
	Audience   string
	GatewayURL string
	TTL        time.Duration
}

var remoteTicketConfig atomic.Pointer[RemoteTicketConfig]

// InitRemoteTicketConfig loads the issuer configuration from the environment.
// An invalid key is logged (without its value) and leaves issuance disabled.
func InitRemoteTicketConfig() {
	cfg := &RemoteTicketConfig{
		Issuer:     common.GetEnvOrDefaultString("REMOTE_TICKET_ISSUER", RemoteTicketDefaultIssuer),
		Audience:   common.GetEnvOrDefaultString("REMOTE_TICKET_AUDIENCE", RemoteTicketDefaultAudience),
		GatewayURL: strings.TrimSpace(os.Getenv("REMOTE_GATEWAY_URL")),
		TTL:        time.Duration(common.GetEnvOrDefault("REMOTE_TICKET_TTL_SECONDS", int(remoteticket.MaxLifetime/time.Second))) * time.Second,
	}
	pemText := strings.ReplaceAll(os.Getenv("REMOTE_TICKET_PRIVATE_KEY"), `\n`, "\n")
	if strings.TrimSpace(pemText) == "" {
		if path := strings.TrimSpace(os.Getenv("REMOTE_TICKET_PRIVATE_KEY_FILE")); path != "" {
			data, err := os.ReadFile(path)
			if err != nil {
				common.SysError(common.LogText("remote ticket private key file cannot be read: %v", err))
			}
			pemText = string(data)
		}
	}
	if strings.TrimSpace(pemText) != "" {
		key, err := remoteticket.ParsePrivateKeyPEM([]byte(pemText))
		if err != nil {
			common.SysError(common.LogText("remote ticket private key is invalid; ticket issuance stays disabled"))
		}
		cfg.PrivateKey = key
	}
	SetRemoteTicketConfig(cfg)
	if cfg.PrivateKey != nil && cfg.GatewayURL != "" {
		common.SysLog(common.LogText("remote session ticket issuer enabled (iss=%s, aud=%s)", cfg.Issuer, cfg.Audience))
	}
}

// SetRemoteTicketConfig replaces the issuer configuration. The TTL is clamped
// to the gateway's 60 second maximum.
func SetRemoteTicketConfig(cfg *RemoteTicketConfig) {
	if cfg == nil {
		remoteTicketConfig.Store(nil)
		return
	}
	clone := *cfg
	if clone.TTL <= 0 || clone.TTL > remoteticket.MaxLifetime {
		clone.TTL = remoteticket.MaxLifetime
	}
	clone.TTL = clone.TTL.Truncate(time.Second)
	if clone.TTL == 0 {
		clone.TTL = remoteticket.MaxLifetime
	}
	remoteTicketConfig.Store(&clone)
}

// RemoteTicketPublicInfo is the non-secret view of the issuer configuration,
// including the public key the gateway needs.
type RemoteTicketPublicInfo struct {
	Configured bool   `json:"configured"`
	PublicKey  string `json:"public_key"`
	Issuer     string `json:"issuer"`
	Audience   string `json:"audience"`
	GatewayURL string `json:"gateway_url"`
	TTLSeconds int    `json:"ttl_seconds"`
}

func GetRemoteTicketPublicInfo() RemoteTicketPublicInfo {
	cfg := remoteTicketConfig.Load()
	if cfg == nil {
		return RemoteTicketPublicInfo{}
	}
	info := RemoteTicketPublicInfo{
		Configured: cfg.PrivateKey != nil && cfg.GatewayURL != "",
		Issuer:     cfg.Issuer,
		Audience:   cfg.Audience,
		GatewayURL: cfg.GatewayURL,
		TTLSeconds: int(cfg.TTL / time.Second),
	}
	if cfg.PrivateKey != nil {
		info.PublicKey = remoteticket.EncodePublicKey(cfg.PrivateKey)
	}
	return info
}

// RemoteSessionRequest is a ticket request from an authenticated user.
// BoardID "" or "auto" selects the user's assigned board. Runtime picks the
// program for a new session from the allowlist (remoteticket.ValidRuntime;
// "" = Claude); it is ignored when resuming, which reattaches to whatever
// program the session already runs.
type RemoteSessionRequest struct {
	UserID          int
	AccessTokenID   int
	BoardID         string
	ResumeSessionID string
	Runtime         string
}

// RemoteSessionGrant is what the client needs to open the gateway connection.
type RemoteSessionGrant struct {
	SessionID  string `json:"session_id"`
	GatewayURL string `json:"gateway_url"`
	Ticket     string `json:"ticket"`
	ExpiresIn  int    `json:"expires_in"`
	BoardID    string `json:"board_id"`
	Mode       string `json:"mode"`
	// Runtime is the program a new session starts ("claude" or "agy");
	// empty for resumed sessions.
	Runtime string `json:"runtime,omitempty"`
	JTI     string `json:"-"`
}

// IssueRemoteSession checks the user's board assignment and session ownership
// and signs a ticket. The board always comes from the server-side assignment;
// a client-named board is only accepted when it is that board.
func IssueRemoteSession(req RemoteSessionRequest) (*RemoteSessionGrant, error) {
	cfg := remoteTicketConfig.Load()
	if cfg == nil || cfg.PrivateKey == nil || cfg.GatewayURL == "" {
		return nil, ErrRemoteTicketNotConfigured
	}
	if !remoteticket.ValidRuntime(req.Runtime) {
		return nil, ErrRemoteRuntimeInvalid
	}
	assignment, err := model.GetRemoteBoardAssignmentByUser(req.UserID)
	if err != nil {
		return nil, err
	}
	requested := strings.TrimSpace(req.BoardID)
	if requested != "" && requested != RemoteBoardAuto && requested != assignment.BoardId {
		return nil, ErrRemoteBoardMismatch
	}
	board, err := model.GetRemoteBoard(assignment.BoardId)
	if errors.Is(err, model.ErrRemoteBoardNotFound) {
		return nil, model.ErrRemoteBoardDisabled
	}
	if err != nil {
		return nil, err
	}
	if board.Status != model.RemoteBoardStatusActive {
		return nil, model.ErrRemoteBoardDisabled
	}

	now := time.Now()
	mode := remoteticket.ModeNew
	sessionID := strings.TrimSpace(req.ResumeSessionID)
	if sessionID != "" {
		if !remoteticket.IsSessionID(sessionID) {
			return nil, model.ErrRemoteSessionNotFound
		}
		session, err := model.GetRemoteSession(sessionID)
		if err != nil {
			return nil, err
		}
		if session.UserId != req.UserID || session.AssignmentId != assignment.Id || session.BoardId != board.BoardId {
			return nil, model.ErrRemoteSessionNotFound
		}
		if err := model.TouchRemoteSession(session.Id, now.Unix()); err != nil {
			return nil, err
		}
		mode = remoteticket.ModeAttach
	} else {
		sessionID = remoteticket.NewSessionID()
		session := &model.RemoteSession{
			SessionId:    sessionID,
			UserId:       req.UserID,
			BoardId:      board.BoardId,
			AssignmentId: assignment.Id,
			TokenId:      req.AccessTokenID,
			CreatedTime:  now.Unix(),
			LastSeenTime: now.Unix(),
		}
		if err := model.CreateRemoteSession(session); err != nil {
			return nil, err
		}
	}

	claims := remoteticket.Claims{
		Iss:   cfg.Issuer,
		Aud:   cfg.Audience,
		Sub:   strconv.Itoa(req.UserID),
		Board: board.BoardId,
		SID:   sessionID,
		Mode:  mode,
		Perm:  remoteticket.PermRW,
		Iat:   now.Unix(),
		Exp:   now.Add(cfg.TTL).Unix(),
		Jti:   remoteticket.NewJTI(),
	}
	if req.AccessTokenID > 0 {
		claims.Tok = strconv.Itoa(req.AccessTokenID)
	}
	grantRuntime := ""
	if mode == remoteticket.ModeNew {
		// Claude stays the default and keeps the old ticket shape (no claim),
		// so gateways and board agents that predate runtimes are unaffected.
		grantRuntime = remoteticket.RuntimeClaude
		if req.Runtime != "" && req.Runtime != remoteticket.RuntimeClaude {
			claims.Runtime = req.Runtime
			grantRuntime = req.Runtime
		}
	}
	ticket, err := remoteticket.Sign(cfg.PrivateKey, claims)
	if err != nil {
		return nil, err
	}
	return &RemoteSessionGrant{
		SessionID:  sessionID,
		GatewayURL: cfg.GatewayURL,
		Ticket:     ticket,
		ExpiresIn:  int(cfg.TTL / time.Second),
		BoardID:    board.BoardId,
		Mode:       mode,
		Runtime:    grantRuntime,
		JTI:        claims.Jti,
	}, nil
}
