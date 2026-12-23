package controller

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type remoteTerminalTokenIssued struct {
	Token string                  `json:"token"`
	Item  remoteTerminalTokenItem `json:"item"`
}

type remoteTerminalTokenStatus struct {
	UserID             int                              `json:"user_id"`
	BoardID            string                           `json:"board_id"`
	Summary            model.RemoteTerminalTokenSummary `json:"summary"`
	Tokens             []map[string]any                 `json:"tokens"`
	OtherConnectTokens int                              `json:"other_connect_tokens"`
}

// setupRemoteTerminalTokenTest gives a root operator with a browser session, a
// common user assigned to a board, and a gateway stub that reports every
// /internal/revoke body it receives.
func setupRemoteTerminalTokenTest(t *testing.T) (service.AuthIdentity, *model.User, chan string) {
	t.Helper()
	_, identity, target := setupAdminUserTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.RemoteBoard{}, &model.RemoteBoardAssignment{}))
	require.NoError(t, model.CreateRemoteBoard(&model.RemoteBoard{BoardId: "board-vip", Name: "VIP", Status: model.RemoteBoardStatusActive}))
	revoked := make(chan string, 16)
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path == "/internal/revoke" && r.Header.Get("Authorization") == "Bearer gw-secret" {
			revoked <- string(body)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(gateway.Close)
	service.SetRemoteGatewayInternalConfig(&service.RemoteGatewayInternalConfig{URL: gateway.URL, Secret: "gw-secret", Attempts: 1})
	t.Cleanup(func() { service.SetRemoteGatewayInternalConfig(nil) })
	return identity, target, revoked
}

func remoteTerminalTokenRequest(t *testing.T, method string, userID int, body, proof string, identity service.AuthIdentity, role int, handler gin.HandlerFunc) securityEnrollmentResponse {
	t.Helper()
	response := adminUserRequest(method, "/api/remote/admin/terminal-tokens/:user_id", body, proof, identity, role, gin.Params{{Key: "user_id", Value: strconv.Itoa(userID)}}, handler)
	var result securityEnrollmentResponse
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &result), response.Body.String())
	return result
}

func issueRemoteTokenProof(t *testing.T, identity service.AuthIdentity, userID int) string {
	t.Helper()
	operation := service.VerificationOperation{Scope: service.VerificationScopeAdminUserRemoteTokenIssue, Context: []byte(fmt.Sprintf(`{"user_id":%d}`, userID))}
	return issueSecurityEnrollmentProof(t, identity, operation, service.VerificationMethodPassword)
}

func countAccessTokens(t *testing.T, userID int) int64 {
	t.Helper()
	var count int64
	require.NoError(t, model.DB.Model(&model.UserAccessToken{}).Where("user_id = ?", userID).Count(&count).Error)
	return count
}

func TestAdminIssueRemoteTerminalTokenRequiresAssignmentAndBoundProof(t *testing.T) {
	identity, target, _ := setupRemoteTerminalTokenTest(t)
	other := &model.User{Username: "other-user", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default", AuthVersion: 1, AffCode: "other-aff"}
	require.NoError(t, model.DB.Create(other).Error)

	// No board yet: refused before any proof is asked for or consumed.
	result := remoteTerminalTokenRequest(t, http.MethodPost, target.Id, `{}`, "", identity, common.RoleRootUser, AdminIssueRemoteTerminalToken)
	assert.False(t, result.Success)
	assert.Equal(t, "The user has no remote board assignment", result.Message)

	_, err := model.AssignRemoteBoard(target.Id, "board-vip", identity.UserID)
	require.NoError(t, err)
	for name, test := range map[string]struct{ body, proof, code string }{
		"missing proof":         {`{}`, "", "SECURITY_PROOF_REQUIRED"},
		"proof for other user":  {`{}`, issueRemoteTokenProof(t, identity, other.Id), "SECURITY_PROOF_CONTEXT_MISMATCH"},
		"expiry under one hour": {fmt.Sprintf(`{"expires_at":%d}`, time.Now().Unix()+60), issueRemoteTokenProof(t, identity, target.Id), ""},
	} {
		result := remoteTerminalTokenRequest(t, http.MethodPost, target.Id, test.body, test.proof, identity, common.RoleRootUser, AdminIssueRemoteTerminalToken)
		assert.False(t, result.Success, name)
		assert.Equal(t, test.code, result.Code, name)
	}
	assert.Zero(t, countAccessTokens(t, target.Id))

	// Admins cannot issue for users at or above their own role.
	require.NoError(t, model.DB.Model(other).Update("role", common.RoleAdminUser).Error)
	result = remoteTerminalTokenRequest(t, http.MethodPost, other.Id, `{}`, issueRemoteTokenProof(t, identity, other.Id), identity, common.RoleAdminUser, AdminIssueRemoteTerminalToken)
	assert.False(t, result.Success)
	assert.Equal(t, "You do not have permission to perform this action.", result.Message)
	assert.Zero(t, countAccessTokens(t, other.Id))
}

func TestAdminRemoteTerminalTokenIssueStatusAndRevoke(t *testing.T) {
	identity, target, revoked := setupRemoteTerminalTokenTest(t)
	_, err := model.AssignRemoteBoard(target.Id, "board-vip", identity.UserID)
	require.NoError(t, err)
	// The customer's own broader token also grants remote:connect; it is never
	// listed, revoked or revealed here, only counted.
	personal := &model.UserAccessToken{Name: "personal", TokenHash: model.AccessTokenFingerprint("nap_personal"), TokenHint: "onal"}
	require.NoError(t, personal.SetScopes([]string{"profile:read", "remote:connect"}))
	require.NoError(t, model.CreateUserAccessToken(target.Id, personal, service.AccessTokenMaxPerUser))

	status := func() remoteTerminalTokenStatus {
		result := remoteTerminalTokenRequest(t, http.MethodGet, target.Id, "", "", identity, common.RoleRootUser, AdminGetRemoteTerminalTokens)
		require.True(t, result.Success, result.Message)
		var status remoteTerminalTokenStatus
		require.NoError(t, common.Unmarshal(result.Data, &status))
		return status
	}
	initial := status()
	assert.Equal(t, "board-vip", initial.BoardID)
	assert.Equal(t, model.RemoteTerminalTokenStatusNone, initial.Summary.Status)
	assert.Empty(t, initial.Tokens)
	assert.Equal(t, 1, initial.OtherConnectTokens)

	// Issue: remote:connect only, raw value returned once, stored hashed.
	proof := issueRemoteTokenProof(t, identity, target.Id)
	expiresAt := time.Now().Unix() + 30*24*3600
	result := remoteTerminalTokenRequest(t, http.MethodPost, target.Id, fmt.Sprintf(`{"expires_at":%d}`, expiresAt), proof, identity, common.RoleRootUser, AdminIssueRemoteTerminalToken)
	require.True(t, result.Success, result.Message)
	var issued remoteTerminalTokenIssued
	require.NoError(t, common.Unmarshal(result.Data, &issued))
	require.Regexp(t, `^nap_[A-Za-z0-9]{43}$`, issued.Token)
	stored, err := model.GetUserAccessToken(target.Id, issued.Item.Id)
	require.NoError(t, err)
	assert.Equal(t, []string{"remote:connect"}, stored.GetScopes())
	assert.Equal(t, model.AccessTokenFingerprint(issued.Token), stored.TokenHash)
	assert.NotEqual(t, issued.Token, stored.TokenHash)
	assert.Equal(t, issued.Token[len(issued.Token)-4:], stored.TokenHint)
	assert.Equal(t, expiresAt, stored.ExpiresAt)
	assert.Equal(t, "Remote terminal", stored.Name)
	var audit model.AuditLog
	require.NoError(t, model.LOG_DB.Where("action = ?", "remote_terminal_token.issue").First(&audit).Error)
	auditJSON, err := common.Marshal(audit)
	require.NoError(t, err)
	assert.Contains(t, string(auditJSON), stored.TokenHash)
	assert.NotContains(t, string(auditJSON), issued.Token, "audit records the fingerprint, never the token")

	// The proof is single-use.
	replay := remoteTerminalTokenRequest(t, http.MethodPost, target.Id, `{}`, proof, identity, common.RoleRootUser, AdminIssueRemoteTerminalToken)
	assert.Equal(t, "SECURITY_PROOF_CONSUMED", replay.Code)

	// Status lists the terminal token by hint only, never the raw value.
	active := status()
	assert.Equal(t, model.RemoteTerminalTokenStatusActive, active.Summary.Status)
	assert.Equal(t, 1, active.Summary.ActiveCount)
	assert.Equal(t, expiresAt, active.Summary.ExpiresAt)
	require.Len(t, active.Tokens, 1)
	assert.Equal(t, stored.TokenHint, active.Tokens[0]["token_hint"])
	for _, field := range []string{"token", "token_ref", "scopes"} {
		assert.NotContains(t, active.Tokens[0], field)
	}

	// Expired terminal tokens alone report expired.
	require.NoError(t, model.DB.Model(stored).Update("expires_at", time.Now().Unix()-10).Error)
	assert.Equal(t, model.RemoteTerminalTokenStatusExpired, status().Summary.Status)

	// Revoke deletes terminal tokens only and notifies the gateway per token.
	result = remoteTerminalTokenRequest(t, http.MethodDelete, target.Id, "", "", identity, common.RoleRootUser, AdminRevokeRemoteTerminalTokens)
	require.True(t, result.Success, result.Message)
	assert.JSONEq(t, `{"revoked":1}`, string(result.Data))
	select {
	case body := <-revoked:
		assert.JSONEq(t, fmt.Sprintf(`{"tok":"%d"}`, stored.Id), body)
	case <-time.After(5 * time.Second):
		t.Fatal("gateway was not notified of the revoked token")
	}
	_, err = model.GetUserAccessToken(target.Id, stored.Id)
	assert.ErrorIs(t, err, model.ErrAccessTokenNotFound)
	_, err = model.GetUserAccessToken(target.Id, personal.Id)
	assert.NoError(t, err, "tokens with other scopes are kept")
	assert.Equal(t, model.RemoteTerminalTokenStatusNone, status().Summary.Status)

	// Revoking again is a no-op and sends nothing.
	result = remoteTerminalTokenRequest(t, http.MethodDelete, target.Id, "", "", identity, common.RoleRootUser, AdminRevokeRemoteTerminalTokens)
	require.True(t, result.Success)
	assert.JSONEq(t, `{"revoked":0}`, string(result.Data))
	assert.Empty(t, revoked)
}
