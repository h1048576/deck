package gui

import (
	"context"
	"encoding/json"
	"math"
	"os/exec"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

var agyWindowPattern = regexp.MustCompile(`^(\d+)([smhd])$`)

type agyBucket struct {
	Name              string   `json:"name"`
	Window            string   `json:"window"`
	RemainingFraction *float64 `json:"remaining_fraction"`
	ResetTime         string   `json:"reset_time"`
}

type agyGroup struct {
	Name    string      `json:"name"`
	Buckets []agyBucket `json:"buckets"`
}

// windowSeconds 返回限额窗口的秒数，用于从短到长排序；无法识别的窗口排在最后。
func (b agyBucket) windowSeconds() int64 {
	window := strings.ToLower(strings.TrimSpace(b.Window))
	switch window {
	case "daily":
		return 86400
	case "weekly":
		return 604800
	}
	match := agyWindowPattern.FindStringSubmatch(window)
	if match == nil {
		return math.MaxInt64
	}
	value, _ := strconv.ParseInt(match[1], 10, 64)
	scale := map[string]int64{"s": 1, "m": 60, "h": 3600, "d": 86400}[match[2]]
	return value * scale
}

func (b agyBucket) windowLabel() string {
	window := strings.ToLower(strings.TrimSpace(b.Window))
	switch window {
	case "daily":
		return "每日"
	case "weekly":
		return "每周"
	}
	if match := agyWindowPattern.FindStringSubmatch(window); match != nil {
		units := map[string]string{"s": "秒", "m": "分钟", "h": "小时", "d": "天"}
		return match[1] + " " + units[match[2]]
	}
	return strings.TrimSpace(b.Name)
}

func loadAntigravityUsage() modelUsage {
	failure := func(message string) modelUsage {
		return modelUsage{Items: []modelUsageItem{}, Error: message}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "agy", "usage", "--json")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	stdout, err := cmd.Output()
	if err != nil {
		if _, lookErr := exec.LookPath("agy"); lookErr != nil {
			return failure("未找到 agy 命令，请先安装 Antigravity CLI 并加入 PATH")
		}
		return failure("agy usage 执行失败，请检查网络或登录状态后刷新")
	}
	var data struct {
		Status  string `json:"status"`
		Command struct {
			Data struct {
				Groups []agyGroup `json:"groups"`
			} `json:"data"`
		} `json:"command"`
	}
	if err := json.Unmarshal(stdout, &data); err != nil {
		return failure("agy usage 返回的数据格式异常")
	}
	items := []modelUsageItem{}
	for _, group := range data.Command.Data.Groups {
		buckets := append([]agyBucket(nil), group.Buckets...)
		sort.SliceStable(buckets, func(i, j int) bool { return buckets[i].windowSeconds() < buckets[j].windowSeconds() })
		title := strings.TrimSpace(group.Name)
		for _, bucket := range buckets {
			item := modelUsageItem{}
			if fraction := bucket.RemainingFraction; fraction != nil && *fraction >= 0 && *fraction <= 1 {
				used := math.Round((1 - *fraction) * 100)
				item.Used = &used
			}
			if reset, err := time.Parse(time.RFC3339, bucket.ResetTime); err == nil {
				item.Reset = reset.Local().Format("2006/01/02 15:04:05")
			}
			if item.Used == nil && item.Reset == "" {
				continue
			}
			window := bucket.windowLabel()
			if window == title {
				window = ""
			}
			parts := make([]string, 0, 2)
			for _, part := range []string{title, window} {
				if part != "" {
					parts = append(parts, part)
				}
			}
			item.Label = strings.Join(parts, " · ")
			if item.Label == "" {
				item.Label = "模型配额"
			}
			items = append(items, item)
		}
	}
	if len(items) == 0 {
		return failure("当前 Antigravity 账号暂无模型用量数据")
	}
	return modelUsage{Items: items}
}
