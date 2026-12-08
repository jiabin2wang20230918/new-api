package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

// codexModelCatalog is the Codex remote model catalog returned by Sub2API for
// GET /v1/models?client_version=. Entries stay raw so every Sub2API metadata
// field reaches the client unchanged.
type codexModelCatalog struct {
	Models []json.RawMessage `json:"models"`
}

// ListCodexModels answers Codex remote model discovery. It asks every OpenAI
// Sub2API channel the caller's models route to for its Codex catalog and keeps
// only the slugs the caller can call through this gateway: the slug must pass the
// same group, token limit and billing filters as ListModels, and the channel
// that listed it must serve it. An empty intersection answers 200 with an
// empty models array; a failure of every Sub2API upstream answers 502.
// Codex is an OpenAI client, so a Sub2API channel is a candidate only when it
// serves at least one gpt-* model; Sub2API channels bound to other platform
// groups (for example a Claude group) are never fetched or merged.
func ListCodexModels(c *gin.Context, clientVersion string) {
	callableModels, ownerGroups, err := getCallableModelNames(c)
	if err != nil {
		writeCodexModelsError(c, http.StatusInternalServerError, "get user group failed", "server_error")
		return
	}

	var channels []*model.Channel
	for _, modelName := range callableModels {
		for _, group := range ownerGroups {
			channel, err := model.GetRandomSatisfiedChannel(group, modelName, 0, nil)
			if err != nil || channel == nil || channel.Type != constant.ChannelTypeSub2API {
				continue
			}
			if slices.ContainsFunc(channels, func(existing *model.Channel) bool { return existing.Id == channel.Id }) {
				continue
			}
			if !slices.ContainsFunc(channel.GetModels(), func(name string) bool { return strings.HasPrefix(name, "gpt-") }) {
				continue
			}
			channels = append(channels, channel)
		}
	}
	slices.SortStableFunc(channels, func(a, b *model.Channel) int {
		if a.GetPriority() != b.GetPriority() {
			return int(b.GetPriority() - a.GetPriority())
		}
		return a.Id - b.Id
	})

	kept := make([]json.RawMessage, 0)
	seenSlugs := make(map[string]bool)
	failedChannels := 0
	for _, channel := range channels {
		catalog, err := fetchSub2APICodexCatalog(channel, clientVersion)
		if err != nil {
			failedChannels++
			common.SysError(common.LogText("fetch Codex model catalog from channel #%d failed: %s", channel.Id, err.Error()))
			continue
		}
		channelModels := channel.GetModels()
		for _, entry := range catalog.Models {
			var item struct {
				Slug string `json:"slug"`
			}
			if common.Unmarshal(entry, &item) != nil || item.Slug == "" || seenSlugs[item.Slug] {
				continue
			}
			if !slices.Contains(callableModels, item.Slug) || !slices.Contains(channelModels, item.Slug) {
				continue
			}
			seenSlugs[item.Slug] = true
			kept = append(kept, entry)
		}
	}

	if len(channels) > 0 && failedChannels == len(channels) {
		writeCodexModelsError(c, http.StatusBadGateway, "upstream model catalog unavailable", "upstream_error")
		return
	}
	c.JSON(http.StatusOK, codexModelCatalog{Models: kept})
}

func fetchSub2APICodexCatalog(channel *model.Channel, clientVersion string) (*codexModelCatalog, error) {
	key, _, apiErr := channel.GetNextEnabledKey()
	if apiErr != nil {
		return nil, fmt.Errorf("failed to get channel key: %w", apiErr)
	}
	key = strings.TrimSpace(key)
	headers, err := buildFetchModelsHeaders(channel, key)
	if err != nil {
		return nil, sanitizeFetchModelsError(err, key)
	}
	baseURL := strings.TrimRight(channel.GetBaseURL(), "/")
	requestURL := fmt.Sprintf("%s/v1/models?client_version=%s", baseURL, url.QueryEscape(clientVersion))
	body, err := getFetchModelsResponseBody(http.MethodGet, requestURL, channel, headers)
	if err != nil {
		return nil, sanitizeFetchModelsError(err, key)
	}
	var catalog codexModelCatalog
	if err := common.Unmarshal(body, &catalog); err != nil {
		return nil, fmt.Errorf("decode Codex model catalog: %w", err)
	}
	if catalog.Models == nil {
		return nil, fmt.Errorf("upstream response has no models array")
	}
	return &catalog, nil
}

func writeCodexModelsError(c *gin.Context, status int, message string, errorType string) {
	c.JSON(status, gin.H{
		"error": types.OpenAIError{
			Message: message,
			Type:    errorType,
		},
	})
}
