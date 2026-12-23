package router

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/remoteticket"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type remoteTestEnv struct {
	t      *testing.T
	engine *gin.Engine
	pub    ed25519.PublicKey
}

type remoteTestResponse struct {
	Status  int
	Success bool           `json:"success"`
	Message string         `json:"message"`
	Code    string         `json:"code"`
	Data    map[string]any `json:"-"`
	RawData any            `json:"data"`
}

func newRemoteTestEnv(t *testing.T) *remoteTestEnv {
	t.Helper()
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserAccessToken{}, &model.AuditLog{}, &model.RemoteBoard{}, &model.RemoteBoardAssignment{}, &model.RemoteSession{}))
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	service.SetRemoteTicketConfig(&service.RemoteTicketConfig{
		PrivateKey: priv, Issuer: "tokenlink", Audience: "tl-sessiongw", GatewayURL: "wss://gateway.test/rt/v1/client", TTL: 30 * time.Second,
	})
	t.Cleanup(func() { service.SetRemoteTicketConfig(nil) })
	engine := gin.New()
	SetApiRouter(engine)
	return &remoteTestEnv{t: t, engine: engine, pub: pub}
}

// user creates a user and returns its id and an access token with scopes.
func (env *remoteTestEnv) user(name string, role int, scopes ...string) (int, string) {
	env.t.Helper()
	user := model.User{Username: name, AffCode: name, Role: role, Group: "default", Status: common.UserStatusEnabled}
	require.NoError(env.t, model.DB.Create(&user).Error)
	suffix, err := common.GenerateRandomCharsKey(43)
	require.NoError(env.t, err)
	raw := model.AccessTokenPrefix + suffix
	token := model.UserAccessToken{Name: name, TokenHash: model.AccessTokenFingerprint(raw), TokenHint: model.AccessTokenHint(raw)}
	require.NoError(env.t, token.SetScopes(scopes))
	require.NoError(env.t, model.CreateUserAccessToken(user.Id, &token, service.AccessTokenMaxPerUser))
	return user.Id, raw
}

func (env *remoteTestEnv) do(method, path, token, body string) remoteTestResponse {
	env.t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	env.engine.ServeHTTP(recorder, req)
	resp := remoteTestResponse{Status: recorder.Code}
	require.NoError(env.t, common.Unmarshal(recorder.Body.Bytes(), &resp), recorder.Body.String())
	resp.Data, _ = resp.RawData.(map[string]any)
	return resp
}

// verifyTicket checks the signature with the public key the admin API exports
// and returns the claims, mirroring what the gateway does.
func (env *remoteTestEnv) verifyTicket(ticket string) remoteticket.Claims {
	env.t.Helper()
	payload, sigText, ok := strings.Cut(ticket, ".")
	require.True(env.t, ok)
	sig, err := base64.RawURLEncoding.DecodeString(sigText)
	require.NoError(env.t, err)
	require.True(env.t, ed25519.Verify(env.pub, []byte(payload), sig), "ticket signature must verify")
	body, err := base64.RawURLEncoding.DecodeString(payload)
	require.NoError(env.t, err)
	var claims remoteticket.Claims
	require.NoError(env.t, common.Unmarshal(body, &claims))
	return claims
}

func TestRemoteBoardAdminAndTicketIssuance(t *testing.T) {
	env := newRemoteTestEnv(t)
	_, adminToken := env.user("remote-admin", common.RoleAdminUser, "remote_board:read", "remote_board:write")
	vipID, vipToken := env.user("vip", common.RoleCommonUser, "remote:connect")
	otherID, otherToken := env.user("other-vip", common.RoleCommonUser, "remote:connect")
	_, noScopeToken := env.user("no-scope", common.RoleCommonUser, "profile:read")
	_, memberAdminScope := env.user("member", common.RoleCommonUser, "remote_board:write")

	// Admin: register boards.
	resp := env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, `{"board_id":"board-01","name":"Board 01","remark":"rack A"}`)
	require.True(t, resp.Success, resp.Message)
	assert.EqualValues(t, model.RemoteBoardStatusActive, resp.Data["status"])
	require.True(t, env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, `{"board_id":"board-02","name":"Board 02"}`).Success)
	require.True(t, env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, `{"board_id":"board-03","name":"Board 03","status":2}`).Success)
	for name, body := range map[string]string{
		"duplicate id": `{"board_id":"board-01","name":"again"}`,
		"bad id":       `{"board_id":"bad id/..","name":"x"}`,
		"empty name":   `{"board_id":"board-09","name":" "}`,
		"bad status":   `{"board_id":"board-09","name":"x","status":7}`,
	} {
		assert.False(t, env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, body).Success, name)
	}
	// Non-admins cannot reach the admin API even with the scope string.
	assert.Equal(t, http.StatusForbidden, env.do(http.MethodPost, "/api/remote/admin/boards", memberAdminScope, `{"board_id":"x","name":"x"}`).Status)

	// Admin: assignments are 1 user : 1 board and only to active boards.
	assign := func(userID int, board string) remoteTestResponse {
		return env.do(http.MethodPost, "/api/remote/admin/assignments", adminToken, `{"user_id":`+strconv.Itoa(userID)+`,"board_id":"`+board+`"}`)
	}
	require.True(t, assign(vipID, "board-01").Success)
	assert.False(t, assign(vipID, "board-02").Success, "user already has a board")
	assert.False(t, assign(otherID, "board-01").Success, "board already taken")
	assert.False(t, assign(otherID, "board-03").Success, "disabled board")
	assert.False(t, assign(otherID, "missing").Success, "unknown board")
	assert.False(t, assign(99999, "board-02").Success, "unknown user")
	require.True(t, assign(otherID, "board-02").Success)

	list := env.do(http.MethodGet, "/api/remote/admin/boards?keyword=board-01", adminToken, "")
	require.True(t, list.Success)
	items := list.Data["items"].([]any)
	require.Len(t, items, 1)
	assert.EqualValues(t, vipID, items[0].(map[string]any)["assigned_user_id"])
	assert.Equal(t, "vip", items[0].(map[string]any)["assigned_username"])

	// Client: authentication and scope.
	assert.Equal(t, http.StatusUnauthorized, env.do(http.MethodPost, "/api/remote/sessions", "", `{}`).Status)
	assert.Equal(t, http.StatusUnauthorized, env.do(http.MethodPost, "/api/remote/sessions", "nap_invalid", `{}`).Status)
	assert.Equal(t, http.StatusForbidden, env.do(http.MethodPost, "/api/remote/sessions", noScopeToken, `{"board_id":"auto"}`).Status)

	// Legacy (unscoped) access tokens are refused even inside their
	// transition window, where other routes still accept them.
	require.NoError(t, model.DB.AutoMigrate(&model.Option{}))
	require.NoError(t, model.EnsureLegacyAccessTokenRetireAt(common.GetTimestamp()))
	legacyRaw := strings.Repeat("a", 32)
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", vipID).Update("access_token", legacyRaw).Error)
	legacy := env.do(http.MethodPost, "/api/remote/sessions", legacyRaw, `{}`)
	assert.Equal(t, http.StatusForbidden, legacy.Status)
	assert.Equal(t, "ACCESS_TOKEN_SCOPE_DENIED", legacy.Code)
	assert.Equal(t, http.StatusOK, env.do(http.MethodGet, "/api/user/self", legacyRaw, "").Status, "legacy token itself must be valid")

	// Client: new session on the assigned board.
	created := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":"auto","resume_session_id":null,"cols":80,"rows":24,"client":{"os":"linux","ver":"0.1.0"}}`)
	require.Equal(t, http.StatusOK, created.Status, created.Message)
	require.True(t, created.Success)
	sid := created.Data["session_id"].(string)
	assert.True(t, remoteticket.IsSessionID(sid))
	assert.Equal(t, "wss://gateway.test/rt/v1/client", created.Data["gateway_url"])
	assert.EqualValues(t, 30, created.Data["expires_in"])
	assert.Equal(t, "board-01", created.Data["board_id"])
	assert.Equal(t, "new", created.Data["mode"])
	claims := env.verifyTicket(created.Data["ticket"].(string))
	assert.Equal(t, "tokenlink", claims.Iss)
	assert.Equal(t, "tl-sessiongw", claims.Aud)
	assert.Equal(t, strconv.Itoa(vipID), claims.Sub)
	assert.NotEmpty(t, claims.Tok)
	assert.Equal(t, "board-01", claims.Board)
	assert.Equal(t, sid, claims.SID)
	assert.Equal(t, "new", claims.Mode)
	assert.Equal(t, "rw", claims.Perm)
	assert.EqualValues(t, 30, claims.Exp-claims.Iat)
	assert.NotEmpty(t, claims.Jti)

	// Naming the assigned board explicitly works; any other board is refused.
	explicit := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":"board-01"}`)
	require.True(t, explicit.Success)
	assert.NotEqual(t, sid, explicit.Data["session_id"])
	forged := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":"board-02"}`)
	assert.Equal(t, http.StatusForbidden, forged.Status)
	assert.Equal(t, "REMOTE_BOARD_MISMATCH", forged.Code)

	// Runtime: Claude is the default and keeps the old ticket shape (no
	// runtime claim); agy is opt-in per new session; only allowlisted ids,
	// never paths, are accepted.
	assert.Equal(t, "claude", created.Data["runtime"])
	assert.Empty(t, claims.Runtime)
	explicitClaude := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"runtime":"claude"}`)
	require.True(t, explicitClaude.Success, explicitClaude.Message)
	assert.Equal(t, "claude", explicitClaude.Data["runtime"])
	assert.Empty(t, env.verifyTicket(explicitClaude.Data["ticket"].(string)).Runtime)
	agy := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":"auto","runtime":"agy"}`)
	require.True(t, agy.Success, agy.Message)
	assert.Equal(t, "agy", agy.Data["runtime"])
	agyClaims := env.verifyTicket(agy.Data["ticket"].(string))
	assert.Equal(t, "agy", agyClaims.Runtime)
	assert.Equal(t, "new", agyClaims.Mode)
	for _, bad := range []string{`"/root/.local/bin/agy"`, `"bash"`, `"AGY"`, `1`} {
		resp := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"runtime":`+bad+`}`)
		assert.Equal(t, http.StatusBadRequest, resp.Status, bad)
	}
	// Resuming ignores runtime: attach reaches the program already running.
	agyResume := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"resume_session_id":"`+agy.Data["session_id"].(string)+`","runtime":"claude"}`)
	require.True(t, agyResume.Success, agyResume.Message)
	assert.Equal(t, "attach", agyResume.Data["mode"])
	assert.Nil(t, agyResume.Data["runtime"])
	assert.Empty(t, env.verifyTicket(agyResume.Data["ticket"].(string)).Runtime)

	// Resume: only the owner's own session on the current assignment.
	attached := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":"auto","resume_session_id":"`+sid+`"}`)
	require.True(t, attached.Success, attached.Message)
	assert.Equal(t, sid, attached.Data["session_id"])
	assert.Equal(t, "attach", attached.Data["mode"])
	assert.Equal(t, "attach", env.verifyTicket(attached.Data["ticket"].(string)).Mode)
	for name, tc := range map[string]struct{ token, sid string }{
		"other user's session": {otherToken, sid},
		"unknown session":      {vipToken, remoteticket.NewSessionID()},
		"malformed session":    {vipToken, "../../etc"},
	} {
		resp := env.do(http.MethodPost, "/api/remote/sessions", tc.token, `{"resume_session_id":"`+tc.sid+`"}`)
		assert.Equal(t, http.StatusForbidden, resp.Status, name)
		assert.Equal(t, "REMOTE_SESSION_NOT_FOUND", resp.Code, name)
	}

	// Disabling the board stops issuance; re-enabling restores it.
	require.True(t, env.do(http.MethodPut, "/api/remote/admin/boards/board-01", adminToken, `{"name":"Board 01","status":2}`).Success)
	disabled := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{}`)
	assert.Equal(t, http.StatusForbidden, disabled.Status)
	assert.Equal(t, "REMOTE_BOARD_DISABLED", disabled.Code)
	require.True(t, env.do(http.MethodPut, "/api/remote/admin/boards/board-01", adminToken, `{"name":"Board 01","status":1}`).Success)
	assert.False(t, env.do(http.MethodPut, "/api/remote/admin/boards/missing", adminToken, `{"name":"x"}`).Success)

	// Unassigning stops issuance, and re-assigning the same board does not
	// revive sessions created under the old assignment.
	assert.Equal(t, http.StatusOK, env.do(http.MethodDelete, "/api/remote/admin/assignments/"+strconv.Itoa(vipID), adminToken, "").Status)
	assert.False(t, env.do(http.MethodDelete, "/api/remote/admin/assignments/"+strconv.Itoa(vipID), adminToken, "").Success)
	unassigned := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{}`)
	assert.Equal(t, http.StatusForbidden, unassigned.Status)
	assert.Equal(t, "REMOTE_BOARD_NOT_ASSIGNED", unassigned.Code)
	require.True(t, assign(vipID, "board-01").Success)
	revived := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"resume_session_id":"`+sid+`"}`)
	assert.Equal(t, http.StatusForbidden, revived.Status)
	assert.Equal(t, "REMOTE_SESSION_NOT_FOUND", revived.Code)

	assignments := env.do(http.MethodGet, "/api/remote/admin/assignments?user_id="+strconv.Itoa(vipID), adminToken, "")
	require.True(t, assignments.Success)
	require.Len(t, assignments.RawData, 1)
	assert.Equal(t, "vip", assignments.RawData.([]any)[0].(map[string]any)["username"])
	sessions := env.do(http.MethodGet, "/api/remote/admin/sessions?user_id="+strconv.Itoa(vipID), adminToken, "")
	require.True(t, sessions.Success)
	assert.EqualValues(t, 4, sessions.Data["total"]) // default, explicit board, explicit claude, agy

	// The admin key endpoint exports the matching public key only.
	key := env.do(http.MethodGet, "/api/remote/admin/ticket-key", adminToken, "")
	require.True(t, key.Success)
	assert.Equal(t, true, key.Data["configured"])
	assert.Equal(t, base64.StdEncoding.EncodeToString(env.pub), key.Data["public_key"])

	// Without a signing key, issuance fails closed with 503.
	service.SetRemoteTicketConfig(&service.RemoteTicketConfig{GatewayURL: "wss://gateway.test/rt/v1/client"})
	unconfigured := env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{}`)
	assert.Equal(t, http.StatusServiceUnavailable, unconfigured.Status)
	assert.Equal(t, "REMOTE_TICKET_NOT_CONFIGURED", unconfigured.Code)
	assert.Equal(t, false, env.do(http.MethodGet, "/api/remote/admin/ticket-key", adminToken, "").Data["configured"])

	// Malformed body.
	service.SetRemoteTicketConfig(&service.RemoteTicketConfig{PrivateKey: ed25519.NewKeyFromSeed(make([]byte, 32)), GatewayURL: "wss://x"})
	assert.Equal(t, http.StatusBadRequest, env.do(http.MethodPost, "/api/remote/sessions", vipToken, `{"board_id":`).Status)
}

// The admin board list carries the gateway's live view: online is true/false
// only when the gateway answered, unregistered connected boards are listed
// against the whole table, and any gateway problem still returns the DB page.
func TestRemoteBoardAdminListGatewayOnlineState(t *testing.T) {
	env := newRemoteTestEnv(t)
	_, adminToken := env.user("remote-admin", common.RoleAdminUser, "remote_board:read", "remote_board:write")
	_, memberToken := env.user("member", common.RoleCommonUser, "remote_board:read")
	for _, id := range []string{"board-a", "board-b", "board-c"} {
		require.True(t, env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, `{"board_id":"`+id+`","name":"`+id+`"}`).Success)
	}

	const secret = "gw-list-secret"
	boardsBody := `{"boards":[
		{"board_id":"board-a","connected_at":"2026-12-20T08:00:00Z","remote_addr":"10.0.0.5","active_sessions":2,"terminals":1},
		{"board_id":"board-c","connected_at":"2026-12-20T09:00:00Z","remote_addr":"10.0.0.7","active_sessions":0},
		{"board_id":"rogue-9","connected_at":"2026-12-20T10:00:00Z","remote_addr":"203.0.113.9","active_sessions":1}
	],"generated_at":"2026-12-20T10:00:01Z"}`
	statusBody := `{"boards":[{"id":"board-b","since":"2026-12-20T07:00:00Z"},{"id":"legacy-1","since":"2026-12-20T07:30:00Z"}],
		"sessions":[{"sid":"s1","board":"board-b"},{"sid":"s2","board":"board-b"}],"file_transfers":[]}`
	gateway := func(boards, status int) *httptest.Server {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer "+secret {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			switch r.URL.Path {
			case "/internal/boards":
				w.WriteHeader(boards)
				_, _ = w.Write([]byte(boardsBody))
			case "/internal/status":
				w.WriteHeader(status)
				_, _ = w.Write([]byte(statusBody))
			default:
				http.NotFound(w, r)
			}
		}))
		t.Cleanup(server.Close)
		return server
	}
	useGateway := func(url, secret string) {
		service.SetRemoteGatewayInternalConfig(&service.RemoteGatewayInternalConfig{URL: url, Secret: secret})
	}
	t.Cleanup(func() { service.SetRemoteGatewayInternalConfig(nil) })
	list := func(query string) remoteTestResponse {
		resp := env.do(http.MethodGet, "/api/remote/admin/boards"+query, adminToken, "")
		require.Equal(t, http.StatusOK, resp.Status)
		require.True(t, resp.Success, resp.Message)
		return resp
	}
	itemsByID := func(resp remoteTestResponse) map[string]map[string]any {
		out := map[string]map[string]any{}
		for _, item := range resp.Data["items"].([]any) {
			out[item.(map[string]any)["board_id"].(string)] = item.(map[string]any)
		}
		return out
	}
	unregisteredIDs := func(resp remoteTestResponse) []string {
		var ids []string
		for _, board := range resp.Data["unregistered_online_boards"].([]any) {
			ids = append(ids, board.(map[string]any)["board_id"].(string))
		}
		return ids
	}

	// Gateway ok: registered online, registered offline, unregistered online.
	useGateway(gateway(http.StatusOK, http.StatusOK).URL+"/", secret)
	resp := list("")
	assert.Equal(t, "ok", resp.Data["gateway_status"])
	assert.EqualValues(t, 3, resp.Data["total"])
	assert.EqualValues(t, 1, resp.Data["page"])
	items := itemsByID(resp)
	assert.Equal(t, true, items["board-a"]["online"])
	assert.EqualValues(t, time.Date(2026, 12, 20, 8, 0, 0, 0, time.UTC).Unix(), items["board-a"]["connected_at"])
	assert.Equal(t, "10.0.0.5", items["board-a"]["remote_addr"])
	assert.EqualValues(t, 2, items["board-a"]["active_sessions"])
	assert.Equal(t, "board-a", items["board-a"]["name"], "existing fields stay")
	assert.Equal(t, false, items["board-b"]["online"])
	assert.EqualValues(t, 0, items["board-b"]["active_sessions"])
	require.Equal(t, []string{"rogue-9"}, unregisteredIDs(resp))
	rogue := resp.Data["unregistered_online_boards"].([]any)[0].(map[string]any)
	assert.Equal(t, "203.0.113.9", rogue["remote_addr"])
	assert.EqualValues(t, 1, rogue["active_sessions"])
	assert.EqualValues(t, time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC).Unix(), rogue["connected_at"])

	// Registered boards outside the current page or filter are not "unregistered".
	resp = list("?keyword=board-b")
	require.Len(t, resp.Data["items"], 1)
	assert.Equal(t, []string{"rogue-9"}, unregisteredIDs(resp))

	// A gateway without /internal/boards falls back to /internal/status.
	useGateway(gateway(http.StatusNotFound, http.StatusOK).URL, secret)
	resp = list("")
	assert.Equal(t, "ok", resp.Data["gateway_status"])
	items = itemsByID(resp)
	assert.Equal(t, true, items["board-b"]["online"])
	assert.EqualValues(t, 2, items["board-b"]["active_sessions"])
	assert.Equal(t, false, items["board-a"]["online"])
	assert.Equal(t, []string{"legacy-1"}, unregisteredIDs(resp))

	// Unconfigured, unreachable, wrong secret and gateway errors: DB rows with
	// online unknown (null), never false.
	closed := gateway(http.StatusOK, http.StatusOK)
	closed.Close()
	for name, tc := range map[string]struct {
		url, secret, status string
	}{
		"unconfigured":       {"", "", "unconfigured"},
		"secret missing":     {gateway(http.StatusOK, http.StatusOK).URL, "", "unconfigured"},
		"unreachable":        {closed.URL, secret, "unreachable"},
		"auth failure":       {gateway(http.StatusOK, http.StatusOK).URL, "wrong-secret", "unreachable"},
		"gateway 5xx":        {gateway(http.StatusInternalServerError, http.StatusOK).URL, secret, "unreachable"},
		"both endpoints 404": {gateway(http.StatusNotFound, http.StatusNotFound).URL, secret, "unreachable"},
	} {
		useGateway(tc.url, tc.secret)
		resp := list("")
		assert.Equal(t, tc.status, resp.Data["gateway_status"], name)
		assert.EqualValues(t, 3, resp.Data["total"], name)
		for id, item := range itemsByID(resp) {
			value, present := item["online"]
			assert.True(t, present, name+" "+id)
			assert.Nil(t, value, name+" "+id)
		}
		assert.Empty(t, resp.Data["unregistered_online_boards"], name)
	}

	// Still admin-only.
	assert.Equal(t, http.StatusForbidden, env.do(http.MethodGet, "/api/remote/admin/boards", memberToken, "").Status)
}

// VIP terminal onboarding on the admin board page: pick the customer by
// username, see and revoke their remote terminal token. Only admins reach
// these routes, and an access token can never issue a terminal token because
// issuing needs a step-up proof that tokens cannot obtain.
func TestRemoteBoardTerminalTokenAdminRoutes(t *testing.T) {
	env := newRemoteTestEnv(t)
	_, adminToken := env.user("remote-admin", common.RoleAdminUser, "remote_board:read", "remote_board:write")
	_, memberToken := env.user("member", common.RoleCommonUser, "remote_board:read", "remote_board:write")
	vipID, _ := env.user("vip-customer", common.RoleCommonUser, "profile:read", "remote:connect")
	require.True(t, env.do(http.MethodPost, "/api/remote/admin/boards", adminToken, `{"board_id":"board-vip","name":"VIP"}`).Success)
	tokensPath := "/api/remote/admin/terminal-tokens/" + strconv.Itoa(vipID)

	// Non-admins are rejected on every new route, whatever scopes they hold.
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "/api/remote/admin/users?keyword=vip"},
		{http.MethodGet, tokensPath},
		{http.MethodPost, tokensPath},
		{http.MethodDelete, tokensPath},
	} {
		assert.Equal(t, http.StatusForbidden, env.do(route.method, route.path, memberToken, `{}`).Status, route.method+" "+route.path)
	}

	// Search by username finds the customer and shows whether they have a board.
	search := env.do(http.MethodGet, "/api/remote/admin/users?keyword=vip-cust", adminToken, "")
	require.True(t, search.Success, search.Message)
	found := search.RawData.([]any)
	require.Len(t, found, 1)
	assert.EqualValues(t, vipID, found[0].(map[string]any)["id"])
	assert.Equal(t, "", found[0].(map[string]any)["board_id"])
	assert.Empty(t, env.do(http.MethodGet, "/api/remote/admin/users?keyword=", adminToken, "").RawData)

	// Assign by username; unknown usernames and empty bodies are refused.
	assert.False(t, env.do(http.MethodPost, "/api/remote/admin/assignments", adminToken, `{"username":"nobody","board_id":"board-vip"}`).Success)
	assert.False(t, env.do(http.MethodPost, "/api/remote/admin/assignments", adminToken, `{"board_id":"board-vip"}`).Success)
	assigned := env.do(http.MethodPost, "/api/remote/admin/assignments", adminToken, `{"username":"vip-customer","board_id":"board-vip"}`)
	require.True(t, assigned.Success, assigned.Message)
	assert.EqualValues(t, vipID, assigned.Data["user_id"])
	search = env.do(http.MethodGet, "/api/remote/admin/users?keyword="+strconv.Itoa(vipID), adminToken, "")
	assert.Equal(t, "board-vip", search.RawData.([]any)[0].(map[string]any)["board_id"])

	// The customer's broader token is not a terminal token: status none.
	listToken := func() map[string]any {
		list := env.do(http.MethodGet, "/api/remote/admin/boards?keyword=board-vip", adminToken, "")
		require.True(t, list.Success)
		return list.Data["items"].([]any)[0].(map[string]any)["terminal_token"].(map[string]any)
	}
	assert.Equal(t, "none", listToken()["status"])
	status := env.do(http.MethodGet, tokensPath, adminToken, "")
	require.True(t, status.Success, status.Message)
	assert.EqualValues(t, 1, status.Data["other_connect_tokens"])

	// A PAT reaches the issue handler but cannot supply the proof.
	issued := env.do(http.MethodPost, tokensPath, adminToken, `{}`)
	assert.Equal(t, http.StatusForbidden, issued.Status)
	assert.Equal(t, "SECURITY_PROOF_REQUIRED", issued.Code)
	var count int64
	require.NoError(t, model.DB.Model(&model.UserAccessToken{}).Where("user_id = ?", vipID).Count(&count).Error)
	assert.EqualValues(t, 1, count)

	// A terminal-only token shows as active in the list and connects; the
	// admin revoke removes it and the desktop client is refused afterwards.
	suffix, err := common.GenerateRandomCharsKey(43)
	require.NoError(t, err)
	raw := model.AccessTokenPrefix + suffix
	terminal := model.UserAccessToken{Name: "Remote terminal", TokenHash: model.AccessTokenFingerprint(raw), TokenHint: model.AccessTokenHint(raw)}
	require.NoError(t, terminal.SetScopes([]string{model.RemoteTerminalTokenScope}))
	require.NoError(t, model.CreateUserAccessToken(vipID, &terminal, service.AccessTokenMaxPerUser))
	assert.Equal(t, "active", listToken()["status"])
	require.True(t, env.do(http.MethodPost, "/api/remote/sessions", raw, `{}`).Success)

	revoked := env.do(http.MethodDelete, tokensPath, adminToken, "")
	require.True(t, revoked.Success, revoked.Message)
	assert.EqualValues(t, 1, revoked.Data["revoked"])
	assert.Equal(t, http.StatusUnauthorized, env.do(http.MethodPost, "/api/remote/sessions", raw, `{}`).Status)
	assert.Equal(t, "none", listToken()["status"])
	require.NoError(t, model.DB.Model(&model.UserAccessToken{}).Where("user_id = ?", vipID).Count(&count).Error)
	assert.EqualValues(t, 1, count, "the customer's other token is kept")
}
