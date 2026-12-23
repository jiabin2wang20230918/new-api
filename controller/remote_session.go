package controller

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

var remoteBoardIDPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

// remoteSessionRequest is the terminal client's body. cols, rows and client
// are accepted for forward compatibility and not used yet. runtime is an
// allowlisted id ("claude" | "agy"; absent = claude), never a path.
type remoteSessionRequest struct {
	BoardID         string  `json:"board_id"`
	ResumeSessionID *string `json:"resume_session_id"`
	Runtime         string  `json:"runtime"`
}

// CreateRemoteSession issues a short-lived gateway ticket for the caller's
// assigned board (POST /api/remote/sessions).
func CreateRemoteSession(c *gin.Context) {
	// Legacy access tokens carry no scopes, so they can never hold
	// remote:connect even while their transition window keeps them valid.
	if c.GetBool("use_access_token") && c.GetBool("access_token_legacy") {
		common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage("The access token lacks the required permission: {{scope}}", map[string]any{"scope": "remote:connect"}), gin.H{"code": "ACCESS_TOKEN_SCOPE_DENIED"})
		return
	}
	var req remoteSessionRequest
	if err := common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<16), &req); err != nil {
		remoteSessionError(c, http.StatusBadRequest, "REMOTE_SESSION_BAD_REQUEST", "Invalid request body")
		return
	}
	issue := service.RemoteSessionRequest{
		UserID:  c.GetInt("id"),
		BoardID: req.BoardID,
		Runtime: req.Runtime,
	}
	if c.GetBool("use_access_token") {
		issue.AccessTokenID = c.GetInt("access_token_id")
	}
	if req.ResumeSessionID != nil {
		issue.ResumeSessionID = *req.ResumeSessionID
	}
	grant, err := service.IssueRemoteSession(issue)
	switch {
	case err == nil:
	case errors.Is(err, service.ErrRemoteRuntimeInvalid):
		remoteSessionError(c, http.StatusBadRequest, "REMOTE_SESSION_RUNTIME_INVALID", "Invalid request body")
		return
	case errors.Is(err, service.ErrRemoteTicketNotConfigured):
		remoteSessionError(c, http.StatusServiceUnavailable, "REMOTE_TICKET_NOT_CONFIGURED", "Remote sessions are not available right now")
		return
	case errors.Is(err, model.ErrRemoteAssignmentNotFound):
		remoteSessionError(c, http.StatusForbidden, "REMOTE_BOARD_NOT_ASSIGNED", "No remote board is assigned to this account")
		return
	case errors.Is(err, service.ErrRemoteBoardMismatch):
		remoteSessionError(c, http.StatusForbidden, "REMOTE_BOARD_MISMATCH", "The requested board is not assigned to this account")
		return
	case errors.Is(err, model.ErrRemoteBoardDisabled):
		remoteSessionError(c, http.StatusForbidden, "REMOTE_BOARD_DISABLED", "The assigned remote board is disabled")
		return
	case errors.Is(err, model.ErrRemoteSessionNotFound):
		remoteSessionError(c, http.StatusForbidden, "REMOTE_SESSION_NOT_FOUND", "Remote session not found")
		return
	default:
		logger.LogError(c.Request.Context(), common.LogText("remote session ticket issuance failed (user_id=%d): %v", issue.UserID, err))
		remoteSessionError(c, http.StatusInternalServerError, "REMOTE_SESSION_INTERNAL_ERROR", "Database error, please contact the administrator")
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("remote session ticket issued (user_id=%d, board=%s, sid=%s, mode=%s, runtime=%s, jti=%s)", issue.UserID, grant.BoardID, grant.SessionID, grant.Mode, grant.Runtime, grant.JTI))
	common.ApiSuccess(c, grant)
}

func remoteSessionError(c *gin.Context, status int, code string, key string) {
	common.ApiErrorStatus(c, status, common.NewMessage(key), gin.H{"code": code})
}

type remoteBoardRequest struct {
	BoardID         string `json:"board_id"`
	Name            string `json:"name"`
	Status          int    `json:"status"`
	Remark          string `json:"remark"`
	DevicePublicKey string `json:"device_public_key"`
}

// normalize trims the fields and validates them; it returns the message key
// of the first problem.
func (req *remoteBoardRequest) normalize() string {
	req.Name = strings.TrimSpace(req.Name)
	req.Remark = strings.TrimSpace(req.Remark)
	req.DevicePublicKey = strings.TrimSpace(req.DevicePublicKey)
	if req.Status == 0 {
		req.Status = model.RemoteBoardStatusActive
	}
	if n := utf8.RuneCountInString(req.Name); n == 0 || n > 64 {
		return "Board name length must be between 1-64"
	}
	if req.Status != model.RemoteBoardStatusActive && req.Status != model.RemoteBoardStatusDisabled {
		return "Invalid board status"
	}
	if utf8.RuneCountInString(req.Remark) > 255 {
		return "Board remark must be at most 255 characters"
	}
	if len(req.DevicePublicKey) > 64 {
		return "Board device public key must be at most 64 characters"
	}
	return ""
}

// remoteBoardListItem is a registered board plus its live gateway state.
// Online is null when the gateway could not be asked.
type remoteBoardListItem struct {
	model.RemoteBoardView
	Online         *bool  `json:"online"`
	ConnectedAt    int64  `json:"connected_at"`
	RemoteAddr     string `json:"remote_addr"`
	ActiveSessions int    `json:"active_sessions"`
	// TerminalToken summarizes the assignee's remote terminal tokens; nil
	// when the board is unassigned.
	TerminalToken *model.RemoteTerminalTokenSummary `json:"terminal_token"`
}

// remoteBoardListPage keeps the usual page fields (page, page_size, total,
// items) and adds the gateway view next to them.
type remoteBoardListPage struct {
	*common.PageInfo
	GatewayStatus            string                             `json:"gateway_status"`
	UnregisteredOnlineBoards []service.RemoteGatewayOnlineBoard `json:"unregistered_online_boards"`
}

func AdminListRemoteBoards(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	type gatewayResult struct {
		status string
		boards []service.RemoteGatewayOnlineBoard
	}
	gatewayDone := make(chan gatewayResult, 1)
	go func() {
		status, boards := service.FetchRemoteGatewayOnlineBoards(c.Request.Context())
		gatewayDone <- gatewayResult{status: status, boards: boards}
	}()
	boards, total, err := model.ListRemoteBoards(c.Query("keyword"), pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	assignees := make([]int, 0, len(boards))
	for _, board := range boards {
		if board.AssignedUserId > 0 {
			assignees = append(assignees, board.AssignedUserId)
		}
	}
	terminalTokens, err := model.ListRemoteTerminalTokens(assignees)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	gateway := <-gatewayDone

	online := make(map[string]service.RemoteGatewayOnlineBoard, len(gateway.boards))
	for _, board := range gateway.boards {
		online[board.BoardID] = board
	}
	now := common.GetTimestamp()
	items := make([]remoteBoardListItem, len(boards))
	onPage := make(map[string]bool, len(boards))
	for i, board := range boards {
		items[i].RemoteBoardView = board
		onPage[board.BoardId] = true
		if board.AssignedUserId > 0 {
			summary := model.SummarizeRemoteTerminalTokens(terminalTokens[board.AssignedUserId], now)
			items[i].TerminalToken = &summary
		}
		if gateway.status != service.RemoteGatewayStatusOK {
			continue
		}
		live, isOnline := online[board.BoardId]
		items[i].Online = &isOnline
		items[i].ConnectedAt = live.ConnectedAt
		items[i].RemoteAddr = live.RemoteAddr
		items[i].ActiveSessions = live.ActiveSessions
	}

	unregistered := []service.RemoteGatewayOnlineBoard{}
	var offPage []string
	for _, board := range gateway.boards {
		if !onPage[board.BoardID] {
			offPage = append(offPage, board.BoardID)
		}
	}
	if len(offPage) > 0 {
		registered, err := model.FilterRegisteredRemoteBoardIDs(offPage)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		for _, board := range gateway.boards {
			if !onPage[board.BoardID] && !registered[board.BoardID] {
				unregistered = append(unregistered, board)
			}
		}
	}

	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(items)
	common.ApiSuccess(c, remoteBoardListPage{PageInfo: pageInfo, GatewayStatus: gateway.status, UnregisteredOnlineBoards: unregistered})
}

func AdminCreateRemoteBoard(c *gin.Context) {
	var req remoteBoardRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	req.BoardID = strings.TrimSpace(req.BoardID)
	if !remoteBoardIDPattern.MatchString(req.BoardID) {
		common.ApiErrorT(c, "Board ID must be 1-64 letters, digits, dots, underscores or hyphens")
		return
	}
	if problem := req.normalize(); problem != "" {
		common.ApiErrorT(c, problem)
		return
	}
	board := &model.RemoteBoard{BoardId: req.BoardID, Name: req.Name, Status: req.Status, Remark: req.Remark, DevicePublicKey: req.DevicePublicKey}
	if err := model.CreateRemoteBoard(board); err != nil {
		remoteAdminError(c, err)
		return
	}
	common.ApiSuccess(c, board)
}

func AdminUpdateRemoteBoard(c *gin.Context) {
	var req remoteBoardRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	if problem := req.normalize(); problem != "" {
		common.ApiErrorT(c, problem)
		return
	}
	board, err := model.UpdateRemoteBoard(c.Param("board_id"), model.RemoteBoardUpdate{
		Name: req.Name, Status: req.Status, Remark: req.Remark, DevicePublicKey: req.DevicePublicKey,
	})
	if err != nil {
		remoteAdminError(c, err)
		return
	}
	common.ApiSuccess(c, board)
}

func AdminListRemoteBoardAssignments(c *gin.Context) {
	userID, _ := strconv.Atoi(c.Query("user_id"))
	assignments, err := model.ListRemoteBoardAssignments(userID, strings.TrimSpace(c.Query("board_id")))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, assignments)
}

// AdminAssignRemoteBoard binds a user, named by user_id or by exact username,
// to a board. user_id wins when both are given.
func AdminAssignRemoteBoard(c *gin.Context) {
	var req struct {
		UserID   int    `json:"user_id"`
		Username string `json:"username"`
		BoardID  string `json:"board_id"`
	}
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || req.UserID < 0 || strings.TrimSpace(req.BoardID) == "" {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if req.UserID == 0 {
		if req.Username == "" {
			common.ApiErrorT(c, "Invalid request body")
			return
		}
		user, err := model.GetRemoteBoardUser(0, req.Username)
		if err != nil {
			remoteAdminError(c, err)
			return
		}
		req.UserID = user.Id
	}
	assignment, err := model.AssignRemoteBoard(req.UserID, strings.TrimSpace(req.BoardID), c.GetInt("id"))
	if err != nil {
		remoteAdminError(c, err)
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("remote board assigned (board=%s, user_id=%d, by=%d)", assignment.BoardId, assignment.UserId, assignment.AssignedBy))
	common.ApiSuccess(c, assignment)
}

func AdminUnassignRemoteBoard(c *gin.Context) {
	userID, err := strconv.Atoi(c.Param("user_id"))
	if err != nil || userID <= 0 {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	if err := model.UnassignRemoteBoard(userID); err != nil {
		remoteAdminError(c, err)
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("remote board unassigned (user_id=%d, by=%d)", userID, c.GetInt("id")))
	common.ApiSuccess(c, nil)
}

func AdminListRemoteSessions(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	userID, _ := strconv.Atoi(c.Query("user_id"))
	sessions, total, err := model.ListRemoteSessions(userID, strings.TrimSpace(c.Query("board_id")), pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(sessions)
	common.ApiSuccess(c, pageInfo)
}

// AdminGetRemoteTicketKey returns the issuer's public settings, including the
// public key the gateway verifies tickets with. The private key never leaves
// the server.
func AdminGetRemoteTicketKey(c *gin.Context) {
	common.ApiSuccess(c, service.GetRemoteTicketPublicInfo())
}

func remoteAdminError(c *gin.Context, err error) {
	keys := map[error]string{
		model.ErrRemoteBoardNotFound:        "Remote board not found",
		model.ErrRemoteBoardExists:          "Board ID already exists",
		model.ErrRemoteBoardDisabled:        "The remote board is disabled",
		model.ErrRemoteBoardAssigned:        "The remote board is already assigned to another user",
		model.ErrRemoteUserAssigned:         "The user already has a remote board; unassign it first",
		model.ErrRemoteAssignmentNotFound:   "The user has no remote board assignment",
		model.ErrRemoteAssignmentUserAbsent: "User not found",
	}
	for target, key := range keys {
		if errors.Is(err, target) {
			common.ApiErrorT(c, key)
			return
		}
	}
	common.ApiError(c, err)
}
