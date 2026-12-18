package model

import (
	"errors"
	"math"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"

	"github.com/bytedance/gopkg/util/gopool"
	"gorm.io/gorm"
)

const (
	BatchUpdateTypeUserQuota = iota
	BatchUpdateTypeTokenQuota
	BatchUpdateTypeUsedQuota
	BatchUpdateTypeChannelUsedQuota
	BatchUpdateTypeRequestCount
	BatchUpdateTypeCount // if you add a new type, you need to add a new map and a new lock
)

var batchUpdateStores []map[int]int
var batchUpdateLocks []sync.Mutex

func init() {
	for range BatchUpdateTypeCount {
		batchUpdateStores = append(batchUpdateStores, make(map[int]int))
		batchUpdateLocks = append(batchUpdateLocks, sync.Mutex{})
	}
}

// batchUpdateRunLock serializes the periodic flush and the shutdown flush so
// a delta re-queued by one run is never written twice by an overlapping run.
var batchUpdateRunLock sync.Mutex

func InitBatchUpdater() {
	gopool.Go(func() {
		for {
			time.Sleep(time.Duration(common.BatchUpdateInterval) * time.Second)
			batchUpdate()
		}
	})
}

// FlushBatchUpdate writes the pending batched quota deltas to the database
// synchronously. main calls it after the HTTP server has drained so the
// deltas of the last interval are not lost on shutdown. A delta whose write
// fails is retried once; if it fails again it is logged with its value so an
// operator can apply it by hand.
func FlushBatchUpdate() {
	if !common.BatchUpdateEnabled {
		return
	}
	batchUpdate()
	if !batchUpdateHasData() {
		return
	}
	batchUpdate()
	for i := range BatchUpdateTypeCount {
		batchUpdateLocks[i].Lock()
		for id, value := range batchUpdateStores[i] {
			common.SysError(common.LogText("batch update delta lost at shutdown: type=%d id=%d value=%d", i, id, value))
		}
		batchUpdateLocks[i].Unlock()
	}
}

func batchUpdateHasData() bool {
	for i := range BatchUpdateTypeCount {
		batchUpdateLocks[i].Lock()
		n := len(batchUpdateStores[i])
		batchUpdateLocks[i].Unlock()
		if n > 0 {
			return true
		}
	}
	return false
}

func addNewRecord(type_ int, id int, value int) {
	batchUpdateLocks[type_].Lock()
	defer batchUpdateLocks[type_].Unlock()
	old, ok := batchUpdateStores[type_][id]
	if !ok {
		batchUpdateStores[type_][id] = value
		return
	}

	sum := old + value
	if (value > 0 && sum < old) || (value < 0 && sum > old) {
		common.SysError(common.LogText("batch update overflow: type=%d id=%d old=%d value=%d", type_, id, old, value))
		if value > 0 {
			sum = math.MaxInt
		} else {
			sum = math.MinInt
		}
	}
	batchUpdateStores[type_][id] = sum
}

// batchUpdate writes the pending deltas. A delta whose database write fails
// goes back into its store, merged with deltas recorded meanwhile, and is
// retried by the next run instead of being dropped.
func batchUpdate() {
	batchUpdateRunLock.Lock()
	defer batchUpdateRunLock.Unlock()
	if !batchUpdateHasData() {
		return
	}

	common.SysLog(common.LogText("batch update started"))
	stores := make([]map[int]int, BatchUpdateTypeCount)
	for i := range BatchUpdateTypeCount {
		batchUpdateLocks[i].Lock()
		stores[i] = batchUpdateStores[i]
		batchUpdateStores[i] = make(map[int]int)
		batchUpdateLocks[i].Unlock()
	}

	for i, store := range stores {
		if i == BatchUpdateTypeUserQuota || i == BatchUpdateTypeUsedQuota || i == BatchUpdateTypeRequestCount {
			continue
		}
		for key, value := range store {
			switch i {
			case BatchUpdateTypeTokenQuota:
				if err := increaseTokenQuota(key, value); err != nil {
					common.SysError(common.LogText("failed to batch update token quota, re-queued: token_id=%d, delta_quota=%d, error=%v", key, value, err))
					addNewRecord(i, key, value)
				}
			case BatchUpdateTypeChannelUsedQuota:
				if err := updateChannelUsedQuota(key, value); err != nil {
					addNewRecord(i, key, value)
				}
			}
		}
	}

	userQuotaStore := stores[BatchUpdateTypeUserQuota]
	usedQuotaStore := stores[BatchUpdateTypeUsedQuota]
	requestCountStore := stores[BatchUpdateTypeRequestCount]

	userIDs := make(map[int]struct{}, len(userQuotaStore)+len(usedQuotaStore)+len(requestCountStore))
	for key := range userQuotaStore {
		userIDs[key] = struct{}{}
	}
	for key := range usedQuotaStore {
		userIDs[key] = struct{}{}
	}
	for key := range requestCountStore {
		userIDs[key] = struct{}{}
	}
	for key := range userIDs {
		quota, usedQuota, requestCount := userQuotaStore[key], usedQuotaStore[key], requestCountStore[key]
		if err := updateUserQuotaUsedQuotaAndRequestCount(key, quota, usedQuota, requestCount); err != nil {
			common.SysError(common.LogText("failed to batch update user quota, re-queued: user_id=%d, delta_quota=%d, delta_used_quota=%d, delta_request_count=%d, error=%v", key, quota, usedQuota, requestCount, err))
			if quota != 0 {
				addNewRecord(BatchUpdateTypeUserQuota, key, quota)
			}
			if usedQuota != 0 {
				addNewRecord(BatchUpdateTypeUsedQuota, key, usedQuota)
			}
			if requestCount != 0 {
				addNewRecord(BatchUpdateTypeRequestCount, key, requestCount)
			}
		}
	}
	common.SysLog(common.LogText("batch update finished"))
}

func RecordExist(err error) (bool, error) {
	if err == nil {
		return true, nil
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return false, err
}

func shouldUpdateRedis(fromDB bool, err error) bool {
	return common.RedisEnabled && fromDB && err == nil
}
