package phone

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestNewCode(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 50; i++ {
		code, err := NewCode()
		require.Nil(t, err)
		assert.True(t, validCode(code), code)
		assert.False(t, strings.ContainsAny(code, "01IO"), "no characters that read alike: %s", code)
		seen[code] = true
	}
	assert.Equal(t, 50, len(seen))
}

func TestFormatAndNormalizeCode(t *testing.T) {
	assert.Equal(t, "K7M2-P9XQ-4DTR", FormatCode("K7M2P9XQ4DTR"))
	assert.Equal(t, "K7M2P9XQ4DTR", NormalizeCode("k7m2-p9xq 4dtr"))
}

func TestCodesAreKeptAndRenewed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "phone-access", "code")
	codes, err := LoadCodes(path)
	require.Nil(t, err)
	first := codes.Current()
	assert.True(t, validCode(first))
	if runtime.GOOS != "windows" {
		info, err := os.Stat(path)
		require.Nil(t, err)
		assert.Equal(t, os.FileMode(0o600), info.Mode().Perm(), "readable by the owner only")
	}

	again, err := LoadCodes(path)
	require.Nil(t, err)
	assert.Equal(t, first, again.Current(), "the code kept is read back")
	assert.True(t, again.Matches(strings.ToLower(FormatCode(first))), "as typed")
	assert.False(t, again.Matches("AAAA-AAAA-AAAA"))
	assert.False(t, again.Matches(""))

	renewed, err := again.Renew()
	require.Nil(t, err)
	assert.NotEqual(t, first, renewed)
	assert.False(t, again.Matches(first), "a new code signs the old one out")
}

func TestDamagedCodeIsReplaced(t *testing.T) {
	path := filepath.Join(t.TempDir(), "code")
	require.Nil(t, os.WriteFile(path, []byte("not a code\n"), 0o600))
	codes, err := LoadCodes(path)
	require.Nil(t, err)
	assert.True(t, validCode(codes.Current()))
}
