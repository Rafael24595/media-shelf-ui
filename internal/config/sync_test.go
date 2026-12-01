package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

const fullSync = `{
  "dir": "repo",
  "ready": [["git", "rev-parse", "--abbrev-ref", "@{u}"]],
  "changes": [["git", "status", "--porcelain", "--untracked-files=all", "--", "data"]],
  "incoming": [["git", "fetch", "--quiet"], ["git", "log", "--oneline", "HEAD..@{u}"]],
  "publish": [["git", "add", "--", "data"], {"run": ["git", "commit", "-m", "{message}"], "may_fail": true}, ["git", "push"]],
  "pull": [["git", "pull", "--ff-only"]]
}`

func writeConfig(t *testing.T, sync string) (string, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	body := `{"data_dir": "data", "schema_file": "schema.json"`
	if sync != "" {
		body += `, "sync": ` + sync
	}
	require.Nil(t, os.WriteFile(path, []byte(body+"}"), 0o644))
	return dir, path
}

func TestSyncReadsBothStepForms(t *testing.T) {
	dir, path := writeConfig(t, fullSync)
	c, err := Read(path)
	require.Nil(t, err)
	s := c.Sync
	assert.Equal(t, filepath.Join(dir, "repo"), s.Dir, "dir is resolved against the config file")
	require.Size(t, 3, s.Publish)
	assert.False(t, s.Publish[0].MayFail)
	assert.True(t, s.Publish[1].MayFail)
	assert.Equal(t, MessagePlaceholder, s.Publish[1].Run[3])
	assert.Equal(t, 2*time.Minute, s.TimeoutDuration())
}

func TestSyncIsOptional(t *testing.T) {
	_, path := writeConfig(t, "")
	c, err := Read(path)
	require.Nil(t, err)
	assert.Nil(t, c.Sync)
}

func TestSyncNeedsEveryAction(t *testing.T) {
	cases := map[string]string{
		`{"ready": [["true"]], "changes": [["true"]], "incoming": [["true"]], "publish": [["true"]], "pull": [["true"]]}`: "dir is required",
		strings.Replace(fullSync, `"pull": [["git", "pull", "--ff-only"]]`, `"pull": []`, 1):                              "pull needs at least one command",
		strings.Replace(fullSync, `["git", "push"]`, `[]`, 1):                                                             "publish[2] has no command",
		strings.Replace(fullSync, `"dir": "repo",`, `"dir": "repo", "timeout_seconds": -1,`, 1):                           "timeout_seconds must be positive",
		strings.Replace(fullSync, `["git", "push"]`, `"git push"`, 1):                                                     "a step is a list of arguments",
	}
	for body, want := range cases {
		_, path := writeConfig(t, body)
		_, err := Read(path)
		require.NotNil(t, err, want)
		assert.True(t, strings.Contains(err.Error(), want), err.Error())
	}
}

func TestStepWritesItsShortFormWhenItCan(t *testing.T) {
	out, err := json.Marshal([]Step{{Run: []string{"git", "push"}}, {Run: []string{"git", "commit"}, MayFail: true}})
	require.Nil(t, err)
	assert.Equal(t, `[["git","push"],{"run":["git","commit"],"may_fail":true}]`, string(out))
}
