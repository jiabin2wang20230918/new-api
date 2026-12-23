package model

import (
	"errors"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"

	"gorm.io/gorm"
)

const (
	RemoteBoardStatusActive   = 1
	RemoteBoardStatusDisabled = 2
)

var (
	ErrRemoteBoardNotFound        = errors.New("remote board not found")
	ErrRemoteBoardExists          = errors.New("remote board already exists")
	ErrRemoteBoardDisabled        = errors.New("remote board is disabled")
	ErrRemoteBoardAssigned        = errors.New("remote board is already assigned")
	ErrRemoteUserAssigned         = errors.New("user already has a remote board")
	ErrRemoteAssignmentNotFound   = errors.New("remote board assignment not found")
	ErrRemoteAssignmentUserAbsent = errors.New("user not found")
	ErrRemoteSessionNotFound      = errors.New("remote session not found")
)

// RemoteBoard is a physical board that runs remote Claude sessions. BoardId is
// the stable external id carried in session tickets.
type RemoteBoard struct {
	Id              int    `json:"id"`
	BoardId         string `json:"board_id" gorm:"type:varchar(64);uniqueIndex"`
	Name            string `json:"name" gorm:"type:varchar(64)"`
	Status          int    `json:"status" gorm:"type:int"`
	Remark          string `json:"remark" gorm:"type:varchar(255)"`
	DevicePublicKey string `json:"device_public_key" gorm:"type:varchar(64)"`
	CreatedTime     int64  `json:"created_time" gorm:"type:bigint"`
	UpdatedTime     int64  `json:"updated_time" gorm:"type:bigint"`
}

func (RemoteBoard) TableName() string {
	return "remote_boards"
}

// RemoteBoardAssignment binds one user to one board. Both columns are unique,
// so the database itself enforces the 1 user : 1 board rule. Unassigning
// deletes the row; sessions remember the assignment id they were created
// under, so a later re-assignment never revives them.
type RemoteBoardAssignment struct {
	Id          int    `json:"id"`
	UserId      int    `json:"user_id" gorm:"uniqueIndex"`
	BoardId     string `json:"board_id" gorm:"type:varchar(64);uniqueIndex"`
	AssignedBy  int    `json:"assigned_by"`
	CreatedTime int64  `json:"created_time" gorm:"type:bigint"`
}

func (RemoteBoardAssignment) TableName() string {
	return "remote_board_assignments"
}

// RemoteSession records a session id issued to a user so that a later
// resume_session_id can be checked for ownership.
type RemoteSession struct {
	Id           int    `json:"id"`
	SessionId    string `json:"session_id" gorm:"type:varchar(96);uniqueIndex"`
	UserId       int    `json:"user_id" gorm:"index"`
	BoardId      string `json:"board_id" gorm:"type:varchar(64);index"`
	AssignmentId int    `json:"assignment_id"`
	TokenId      int    `json:"token_id"`
	CreatedTime  int64  `json:"created_time" gorm:"type:bigint"`
	LastSeenTime int64  `json:"last_seen_time" gorm:"type:bigint"`
}

func (RemoteSession) TableName() string {
	return "remote_sessions"
}

// RemoteBoardView is a board with its current assignee, for the admin list.
type RemoteBoardView struct {
	RemoteBoard
	AssignedUserId   int    `json:"assigned_user_id"`
	AssignedUsername string `json:"assigned_username"`
	AssignedTime     int64  `json:"assigned_time"`
}

// RemoteBoardAssignmentView adds the assignee's username.
type RemoteBoardAssignmentView struct {
	RemoteBoardAssignment
	Username string `json:"username"`
}

func CreateRemoteBoard(board *RemoteBoard) error {
	now := common.GetTimestamp()
	board.Id = 0
	board.CreatedTime = now
	board.UpdatedTime = now
	return DB.Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&RemoteBoard{}).Where("board_id = ?", board.BoardId).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrRemoteBoardExists
		}
		return tx.Create(board).Error
	})
}

// RemoteBoardUpdate holds the editable board fields.
type RemoteBoardUpdate struct {
	Name            string
	Status          int
	Remark          string
	DevicePublicKey string
}

func UpdateRemoteBoard(boardID string, update RemoteBoardUpdate) (*RemoteBoard, error) {
	result := DB.Model(&RemoteBoard{}).Where("board_id = ?", boardID).Updates(map[string]any{
		"name":              update.Name,
		"status":            update.Status,
		"remark":            update.Remark,
		"device_public_key": update.DevicePublicKey,
		"updated_time":      common.GetTimestamp(),
	})
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, ErrRemoteBoardNotFound
	}
	return GetRemoteBoard(boardID)
}

func GetRemoteBoard(boardID string) (*RemoteBoard, error) {
	var board RemoteBoard
	err := DB.Where("board_id = ?", boardID).First(&board).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrRemoteBoardNotFound
	}
	if err != nil {
		return nil, err
	}
	return &board, nil
}

func ListRemoteBoards(keyword string, offset, limit int) ([]RemoteBoardView, int64, error) {
	query := DB.Model(&RemoteBoard{})
	if keyword = strings.TrimSpace(keyword); keyword != "" {
		query = query.Where("board_id LIKE ? OR name LIKE ?", "%"+keyword+"%", "%"+keyword+"%")
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var boards []RemoteBoard
	if err := query.Order("id desc").Offset(offset).Limit(limit).Find(&boards).Error; err != nil {
		return nil, 0, err
	}
	views := make([]RemoteBoardView, len(boards))
	boardIDs := make([]string, len(boards))
	for i, board := range boards {
		views[i].RemoteBoard = board
		boardIDs[i] = board.BoardId
	}
	if len(boards) == 0 {
		return views, total, nil
	}
	assignments, err := listRemoteBoardAssignmentViews(DB.Where("board_id IN ?", boardIDs))
	if err != nil {
		return nil, 0, err
	}
	byBoard := make(map[string]RemoteBoardAssignmentView, len(assignments))
	for _, assignment := range assignments {
		byBoard[assignment.BoardId] = assignment
	}
	for i := range views {
		if assignment, ok := byBoard[views[i].BoardId]; ok {
			views[i].AssignedUserId = assignment.UserId
			views[i].AssignedUsername = assignment.Username
			views[i].AssignedTime = assignment.CreatedTime
		}
	}
	return views, total, nil
}

// FilterRegisteredRemoteBoardIDs returns the subset of boardIDs that exist in
// remote_boards.
func FilterRegisteredRemoteBoardIDs(boardIDs []string) (map[string]bool, error) {
	registered := make(map[string]bool, len(boardIDs))
	for chunk := range slices.Chunk(boardIDs, 500) {
		var found []string
		if err := DB.Model(&RemoteBoard{}).Where("board_id IN ?", chunk).Pluck("board_id", &found).Error; err != nil {
			return nil, err
		}
		for _, id := range found {
			registered[id] = true
		}
	}
	return registered, nil
}

// AssignRemoteBoard binds userID to an active board. It fails when either
// side already has an assignment; the unique indexes back this check up
// against concurrent requests.
func AssignRemoteBoard(userID int, boardID string, assignedBy int) (*RemoteBoardAssignment, error) {
	assignment := &RemoteBoardAssignment{UserId: userID, BoardId: boardID, AssignedBy: assignedBy, CreatedTime: common.GetTimestamp()}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var board RemoteBoard
		if err := lockForUpdate(tx).Where("board_id = ?", boardID).First(&board).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrRemoteBoardNotFound
			}
			return err
		}
		if board.Status != RemoteBoardStatusActive {
			return ErrRemoteBoardDisabled
		}
		var userCount int64
		if err := tx.Model(&User{}).Where("id = ?", userID).Count(&userCount).Error; err != nil {
			return err
		}
		if userCount == 0 {
			return ErrRemoteAssignmentUserAbsent
		}
		var existing []RemoteBoardAssignment
		if err := tx.Where("user_id = ? OR board_id = ?", userID, boardID).Find(&existing).Error; err != nil {
			return err
		}
		if slices.ContainsFunc(existing, func(other RemoteBoardAssignment) bool { return other.UserId == userID }) {
			return ErrRemoteUserAssigned
		}
		if len(existing) > 0 {
			return ErrRemoteBoardAssigned
		}
		return tx.Create(assignment).Error
	})
	if err != nil {
		return nil, err
	}
	return assignment, nil
}

func UnassignRemoteBoard(userID int) error {
	result := DB.Where("user_id = ?", userID).Delete(&RemoteBoardAssignment{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return ErrRemoteAssignmentNotFound
	}
	return nil
}

func GetRemoteBoardAssignmentByUser(userID int) (*RemoteBoardAssignment, error) {
	var assignment RemoteBoardAssignment
	err := DB.Where("user_id = ?", userID).First(&assignment).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrRemoteAssignmentNotFound
	}
	if err != nil {
		return nil, err
	}
	return &assignment, nil
}

// ListRemoteBoardAssignments filters by user and/or board; zero values match
// everything.
func ListRemoteBoardAssignments(userID int, boardID string) ([]RemoteBoardAssignmentView, error) {
	query := DB.Model(&RemoteBoardAssignment{})
	if userID > 0 {
		query = query.Where("user_id = ?", userID)
	}
	if boardID != "" {
		query = query.Where("board_id = ?", boardID)
	}
	return listRemoteBoardAssignmentViews(query.Order("id desc"))
}

func listRemoteBoardAssignmentViews(query *gorm.DB) ([]RemoteBoardAssignmentView, error) {
	var assignments []RemoteBoardAssignment
	if err := query.Find(&assignments).Error; err != nil {
		return nil, err
	}
	views := make([]RemoteBoardAssignmentView, len(assignments))
	userIDs := make([]int, len(assignments))
	for i, assignment := range assignments {
		views[i].RemoteBoardAssignment = assignment
		userIDs[i] = assignment.UserId
	}
	if len(assignments) == 0 {
		return views, nil
	}
	var users []User
	if err := DB.Unscoped().Select("id", "username").Where("id IN ?", userIDs).Find(&users).Error; err != nil {
		return nil, err
	}
	names := make(map[int]string, len(users))
	for _, user := range users {
		names[user.Id] = user.Username
	}
	for i := range views {
		views[i].Username = names[views[i].UserId]
	}
	return views, nil
}

func CreateRemoteSession(session *RemoteSession) error {
	session.Id = 0
	return DB.Create(session).Error
}

func GetRemoteSession(sessionID string) (*RemoteSession, error) {
	var session RemoteSession
	err := DB.Where("session_id = ?", sessionID).First(&session).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrRemoteSessionNotFound
	}
	if err != nil {
		return nil, err
	}
	return &session, nil
}

func TouchRemoteSession(id int, now int64) error {
	return DB.Model(&RemoteSession{}).Where("id = ?", id).Update("last_seen_time", now).Error
}

func ListRemoteSessions(userID int, boardID string, offset, limit int) ([]RemoteSession, int64, error) {
	query := DB.Model(&RemoteSession{})
	if userID > 0 {
		query = query.Where("user_id = ?", userID)
	}
	if boardID != "" {
		query = query.Where("board_id = ?", boardID)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var sessions []RemoteSession
	if err := query.Order("id desc").Offset(offset).Limit(limit).Find(&sessions).Error; err != nil {
		return nil, 0, err
	}
	return sessions, total, nil
}

// RemoteBoardUser is the slice of a user the remote board admin works with
// when picking or checking an assignee.
type RemoteBoardUser struct {
	Id          int    `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Role        int    `json:"role"`
	Status      int    `json:"status"`
	BoardId     string `json:"board_id"`
}

const remoteBoardUserSearchLimit = 20

// SearchRemoteBoardUsers finds live users by exact id, or by username or
// display name containing keyword, with their current board if any.
func SearchRemoteBoardUsers(keyword string) ([]RemoteBoardUser, error) {
	users := make([]RemoteBoardUser, 0)
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		return users, nil
	}
	pattern := "%" + keyword + "%"
	query := DB.Model(&User{}).Select("id", "username", "display_name", "role", "status")
	if id, err := strconv.Atoi(keyword); err == nil && id > 0 {
		query = query.Where("id = ? OR username LIKE ? OR display_name LIKE ?", id, pattern, pattern)
	} else {
		query = query.Where("username LIKE ? OR display_name LIKE ?", pattern, pattern)
	}
	if err := query.Order("id asc").Limit(remoteBoardUserSearchLimit).Find(&users).Error; err != nil {
		return nil, err
	}
	if len(users) == 0 {
		return users, nil
	}
	userIDs := make([]int, len(users))
	for i, user := range users {
		userIDs[i] = user.Id
	}
	var assignments []RemoteBoardAssignment
	if err := DB.Where("user_id IN ?", userIDs).Find(&assignments).Error; err != nil {
		return nil, err
	}
	boards := make(map[int]string, len(assignments))
	for _, assignment := range assignments {
		boards[assignment.UserId] = assignment.BoardId
	}
	for i := range users {
		users[i].BoardId = boards[users[i].Id]
	}
	return users, nil
}

// GetRemoteBoardUser loads a live (not deleted) user by id, or by exact
// username when id is 0.
func GetRemoteBoardUser(id int, username string) (*RemoteBoardUser, error) {
	query := DB.Model(&User{}).Select("id", "username", "display_name", "role", "status")
	switch {
	case id > 0:
		query = query.Where("id = ?", id)
	case username != "":
		query = query.Where("username = ?", username)
	default:
		return nil, ErrRemoteAssignmentUserAbsent
	}
	var user RemoteBoardUser
	err := query.First(&user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrRemoteAssignmentUserAbsent
	}
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// RemoteTerminalTokenScope is the only scope of a remote terminal token: an
// access token whose whole grant is remote:connect, so it can do nothing but
// open sessions on the owner's assigned board. Admins issue and revoke these
// tokens for a user; tokens granting more than this are never touched.
const RemoteTerminalTokenScope = "remote:connect"

// remoteTerminalTokenScopes is the stored scopes value of a remote terminal
// token. Scope lists are stored sorted and de-duplicated, so the single-scope
// grant always serializes to exactly this string.
var remoteTerminalTokenScopes = `["` + RemoteTerminalTokenScope + `"]`

const (
	RemoteTerminalTokenStatusNone    = "none"
	RemoteTerminalTokenStatusActive  = "active"
	RemoteTerminalTokenStatusExpired = "expired"
)

// RemoteTerminalTokenSummary is what the board list shows for an assignee:
// active when at least one terminal token is unexpired (the access token
// middleware rejects only expired or unknown tokens), expired when tokens
// exist but all have expired, none otherwise. ExpiresAt is the latest expiry
// of the active tokens, 0 when one of them never expires.
type RemoteTerminalTokenSummary struct {
	Status      string `json:"status"`
	ActiveCount int    `json:"active_count"`
	ExpiresAt   int64  `json:"expires_at"`
}

func SummarizeRemoteTerminalTokens(tokens []UserAccessToken, now int64) RemoteTerminalTokenSummary {
	summary := RemoteTerminalTokenSummary{Status: RemoteTerminalTokenStatusNone}
	if len(tokens) > 0 {
		summary.Status = RemoteTerminalTokenStatusExpired
	}
	neverExpires := false
	for _, token := range tokens {
		if token.Expired(now) {
			continue
		}
		summary.Status = RemoteTerminalTokenStatusActive
		summary.ActiveCount++
		neverExpires = neverExpires || token.ExpiresAt == 0
		summary.ExpiresAt = max(summary.ExpiresAt, token.ExpiresAt)
	}
	if neverExpires {
		summary.ExpiresAt = 0
	}
	return summary
}

// ListRemoteTerminalTokens returns the remote terminal tokens of each user,
// newest first.
func ListRemoteTerminalTokens(userIDs []int) (map[int][]UserAccessToken, error) {
	byUser := make(map[int][]UserAccessToken, len(userIDs))
	if len(userIDs) == 0 {
		return byUser, nil
	}
	var tokens []UserAccessToken
	if err := DB.Where("user_id IN ? AND scopes = ?", userIDs, remoteTerminalTokenScopes).
		Order("created_at DESC").Order("id DESC").Find(&tokens).Error; err != nil {
		return nil, err
	}
	for _, token := range tokens {
		byUser[token.UserId] = append(byUser[token.UserId], token)
	}
	return byUser, nil
}

// CountOtherRemoteConnectTokens counts the user's access tokens that grant
// remote:connect together with other scopes. They are not terminal tokens,
// so the admin page neither lists nor revokes them, only reports how many
// exist.
func CountOtherRemoteConnectTokens(userID int) (int64, error) {
	var count int64
	err := DB.Model(&UserAccessToken{}).
		Where("user_id = ? AND scopes <> ? AND scopes LIKE ?", userID, remoteTerminalTokenScopes, `%"`+RemoteTerminalTokenScope+`"%`).
		Count(&count).Error
	return count, err
}

// DeleteRemoteTerminalTokens hard-deletes every remote terminal token of the
// user and returns the deleted rows.
func DeleteRemoteTerminalTokens(userID int) ([]UserAccessToken, error) {
	var tokens []UserAccessToken
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("user_id = ? AND scopes = ?", userID, remoteTerminalTokenScopes).Find(&tokens).Error; err != nil {
			return err
		}
		if len(tokens) == 0 {
			return nil
		}
		ids := make([]int, len(tokens))
		for i, token := range tokens {
			ids[i] = token.Id
		}
		return tx.Where("id IN ? AND user_id = ?", ids, userID).Delete(&UserAccessToken{}).Error
	})
	if err != nil {
		return nil, err
	}
	return tokens, nil
}
