package controller

import (
	"errors"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// defaultRemoteTerminalTokenName labels admin-issued terminal tokens in the
// customer's own access token list.
const defaultRemoteTerminalTokenName = "Remote terminal"

// remoteTerminalTokenItem describes a terminal token without its secret; only
// the last four characters (token_hint) are ever shown again.
type remoteTerminalTokenItem struct {
	Id         int    `json:"id"`
	Name       string `json:"name"`
	TokenHint  string `json:"token_hint"`
	ExpiresAt  int64  `json:"expires_at"`
	Expired    bool   `json:"expired"`
	CreatedAt  int64  `json:"created_at"`
	LastUsedAt int64  `json:"last_used_at"`
	LastUsedIp string `json:"last_used_ip"`
}

func newRemoteTerminalTokenItem(token *model.UserAccessToken, now int64) remoteTerminalTokenItem {
	return remoteTerminalTokenItem{
		Id: token.Id, Name: token.Name, TokenHint: token.TokenHint, ExpiresAt: token.ExpiresAt,
		Expired: token.Expired(now), CreatedAt: token.CreatedAt, LastUsedAt: token.LastUsedAt, LastUsedIp: token.LastUsedIp,
	}
}

// loadManagedRemoteBoardUser resolves the :user_id path parameter to a live
// user the caller may manage (admins act only on users below their role; root
// acts on everyone). It writes the error response and returns nil otherwise.
func loadManagedRemoteBoardUser(c *gin.Context) *model.RemoteBoardUser {
	userID, err := strconv.Atoi(c.Param("user_id"))
	if err != nil || userID <= 0 {
		common.ApiErrorT(c, "Invalid user ID")
		return nil
	}
	user, err := model.GetRemoteBoardUser(userID, "")
	if err != nil {
		remoteAdminError(c, err)
		return nil
	}
	if !canManageTargetRole(c.GetInt("role"), user.Role) {
		common.ApiErrorT(c, "You do not have permission to perform this action.")
		return nil
	}
	return user
}

// AdminSearchRemoteBoardUsers finds assignee candidates by id, username or
// display name (GET /api/remote/admin/users?keyword=).
func AdminSearchRemoteBoardUsers(c *gin.Context) {
	users, err := model.SearchRemoteBoardUsers(c.Query("keyword"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, users)
}

// AdminGetRemoteTerminalTokens reports a user's remote terminal tokens
// (GET /api/remote/admin/terminal-tokens/:user_id). Tokens with any other
// scope are only counted, never described.
func AdminGetRemoteTerminalTokens(c *gin.Context) {
	user := loadManagedRemoteBoardUser(c)
	if user == nil {
		return
	}
	byUser, err := model.ListRemoteTerminalTokens([]int{user.Id})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	others, err := model.CountOtherRemoteConnectTokens(user.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	boardID := ""
	assignment, err := model.GetRemoteBoardAssignmentByUser(user.Id)
	switch {
	case err == nil:
		boardID = assignment.BoardId
	case !errors.Is(err, model.ErrRemoteAssignmentNotFound):
		common.ApiError(c, err)
		return
	}
	now := common.GetTimestamp()
	tokens := byUser[user.Id]
	items := make([]remoteTerminalTokenItem, len(tokens))
	for i := range tokens {
		items[i] = newRemoteTerminalTokenItem(&tokens[i], now)
	}
	common.ApiSuccess(c, gin.H{
		"user_id":              user.Id,
		"username":             user.Username,
		"user_status":          user.Status,
		"board_id":             boardID,
		"summary":              model.SummarizeRemoteTerminalTokens(tokens, now),
		"tokens":               items,
		"other_connect_tokens": others,
	})
}

// AdminIssueRemoteTerminalToken creates an access token whose only scope is
// remote:connect for a user who has a board assigned
// (POST /api/remote/admin/terminal-tokens/:user_id). Everything is validated
// before the admin's step-up proof is consumed. The raw token appears in this
// response only; the database keeps its SHA-256 fingerprint.
func AdminIssueRemoteTerminalToken(c *gin.Context) {
	user := loadManagedRemoteBoardUser(c)
	if user == nil {
		return
	}
	var req struct {
		Name      string `json:"name"`
		ExpiresAt int64  `json:"expires_at"`
	}
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		req.Name = defaultRemoteTerminalTokenName
	}
	name, ok := normalizeAccessTokenName(req.Name)
	if !ok {
		common.ApiErrorT(c, "Access token name must be 1 to 64 characters.")
		return
	}
	now := common.GetTimestamp()
	if req.ExpiresAt != 0 && req.ExpiresAt < now+accessTokenMinLifetimeSecs {
		common.ApiErrorT(c, "Access token expiry must be at least one hour from now.")
		return
	}
	if user.Status != common.UserStatusEnabled {
		common.ApiErrorT(c, "User has been banned")
		return
	}
	// The token can only open sessions on the assigned board, so issuing one
	// to a user without a board would hand out a credential with no use.
	assignment, err := model.GetRemoteBoardAssignmentByUser(user.Id)
	if err != nil {
		remoteAdminError(c, err)
		return
	}
	authorization := requireAdminUserProof(c, service.VerificationScopeAdminUserRemoteTokenIssue, service.AdminUserContext{UserID: user.Id})
	if authorization == nil {
		return
	}
	suffix, err := common.GenerateRandomCharsKey(43)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	raw := model.AccessTokenPrefix + suffix
	token := &model.UserAccessToken{
		Name:      name,
		TokenHash: model.AccessTokenFingerprint(raw),
		TokenHint: model.AccessTokenHint(raw),
		ExpiresAt: req.ExpiresAt,
		CreatedAt: now,
	}
	if err := token.SetScopes([]string{model.RemoteTerminalTokenScope}); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.CreateUserAccessToken(user.Id, token, service.AccessTokenMaxPerUser); err != nil {
		if errors.Is(err, model.ErrAccessTokenLimit) {
			common.ApiErrorT(c, "The user has reached the limit of {{count}} access tokens", map[string]any{"count": service.AccessTokenMaxPerUser})
			return
		}
		common.ApiError(c, err)
		return
	}
	recordManageAuditFor(c, user.Id, "remote_terminal_token.issue", map[string]any{
		"username":            user.Username,
		"id":                  user.Id,
		"board_id":            assignment.BoardId,
		"token_id":            token.Id,
		"token_ref":           token.TokenHash,
		"expires_at":          token.ExpiresAt,
		"verification_method": authorization.Method,
	})
	logger.LogInfo(c.Request.Context(), common.LogText("remote terminal token issued (user_id=%d, token_id=%d, by=%d)", user.Id, token.Id, c.GetInt("id")))
	common.ApiSuccess(c, gin.H{"token": raw, "item": newRemoteTerminalTokenItem(token, now)})
}

// AdminRevokeRemoteTerminalTokens deletes every remote terminal token of the
// user (DELETE /api/remote/admin/terminal-tokens/:user_id) and asks the
// gateway to purge the files uploaded with each one. Tokens with other scopes
// are left alone.
func AdminRevokeRemoteTerminalTokens(c *gin.Context) {
	user := loadManagedRemoteBoardUser(c)
	if user == nil {
		return
	}
	tokens, err := model.DeleteRemoteTerminalTokens(user.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	ids := make([]int, len(tokens))
	for i, token := range tokens {
		ids[i] = token.Id
		// Best effort, in the background; it never fails the revoke.
		service.NotifyRemoteAccessTokenDeleted(token.Id)
	}
	if len(tokens) > 0 {
		recordManageAuditFor(c, user.Id, "remote_terminal_token.revoke", map[string]any{
			"username":  user.Username,
			"id":        user.Id,
			"count":     len(tokens),
			"token_ids": ids,
		})
		logger.LogInfo(c.Request.Context(), common.LogText("remote terminal tokens revoked (user_id=%d, count=%d, by=%d)", user.Id, len(tokens), c.GetInt("id")))
	}
	common.ApiSuccess(c, gin.H{"revoked": len(tokens)})
}
