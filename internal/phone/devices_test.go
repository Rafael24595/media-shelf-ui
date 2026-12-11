package phone

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// clock is a time the test moves by hand.
type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func newTestDevices(t *testing.T) (*Devices, *clock, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "phone-access", "devices.json")
	d, err := LoadDevices(path)
	require.Nil(t, err)
	c := &clock{t: time.Date(2026, 12, 11, 20, 0, 0, 0, time.UTC)}
	d.now = c.now
	return d, c, path
}

func TestDevicesAreKeptWithoutTheirKeys(t *testing.T) {
	d, _, path := newTestDevices(t)
	key, dev, err := d.Add(pixelUA, "192.168.1.50")
	require.Nil(t, err)
	assert.Equal(t, "DEV-0001", dev.ID)
	raw, err := os.ReadFile(path)
	require.Nil(t, err)
	assert.NotInside(t, key, string(raw), "the file never holds the key")
	assert.Inside(t, hashKey(key), string(raw))

	again, err := LoadDevices(path)
	require.Nil(t, err)
	assert.True(t, again.Seen(key, "192.168.1.51"), "read back, the key still lets the phone in")
	assert.False(t, again.Seen(hashKey(key), "192.168.1.51"), "its hash is no key")
	assert.False(t, again.Seen("", "192.168.1.51"))
}

func TestDeviceIDsAreNeverReused(t *testing.T) {
	d, _, path := newTestDevices(t)
	_, _, err := d.Add(pixelUA, "a")
	require.Nil(t, err)
	_, _, err = d.Add(pixelUA, "b")
	require.Nil(t, err)
	require.Nil(t, d.SignOutAll())
	again, err := LoadDevices(path)
	require.Nil(t, err)
	_, dev, err := again.Add(pixelUA, "c")
	require.Nil(t, err)
	assert.Equal(t, "DEV-0003", dev.ID)
}

func TestLastSeenIsWrittenAtMostOnceAMinute(t *testing.T) {
	d, c, path := newTestDevices(t)
	key, _, err := d.Add(pixelUA, "192.168.1.50")
	require.Nil(t, err)
	stored := func() Device {
		again, err := LoadDevices(path)
		require.Nil(t, err)
		return again.List()[0]
	}

	c.t = c.t.Add(30 * time.Second)
	assert.True(t, d.Seen(key, "192.168.1.60"))
	assert.Equal(t, c.t, d.List()[0].LastSeen, "known at once")
	assert.Equal(t, "192.168.1.60", d.List()[0].Address)
	assert.Equal(t, "192.168.1.50", stored().Address, "not written yet")

	c.t = c.t.Add(31 * time.Second)
	assert.True(t, d.Seen(key, "192.168.1.61"))
	assert.Equal(t, "192.168.1.61", stored().Address, "a minute after the last write")

	c.t = c.t.Add(time.Second)
	assert.True(t, d.Seen(key, "192.168.1.62"))
	assert.Equal(t, "192.168.1.61", stored().Address)
	require.Nil(t, d.Flush())
	assert.Equal(t, "192.168.1.62", stored().Address, "flushed as the server stops")
}

func TestDevicesListTheLastSeenFirst(t *testing.T) {
	d, c, _ := newTestDevices(t)
	first, _, err := d.Add(pixelUA, "a")
	require.Nil(t, err)
	c.t = c.t.Add(time.Hour)
	_, _, err = d.Add(pixelUA, "b")
	require.Nil(t, err)
	assert.Equal(t, "DEV-0002", d.List()[0].ID)
	c.t = c.t.Add(time.Hour)
	d.Seen(first, "a")
	assert.Equal(t, "DEV-0001", d.List()[0].ID)
}

func TestRenamingAndSigningOut(t *testing.T) {
	d, _, path := newTestDevices(t)
	first, _, err := d.Add(pixelUA, "a")
	require.Nil(t, err)
	second, _, err := d.Add(pixelUA, "b")
	require.Nil(t, err)

	require.Nil(t, d.Rename("DEV-0002", "  Rafa's phone "))
	assert.ErrorIs(t, d.Rename("DEV-0002", "   "), ErrBadName)
	assert.ErrorIs(t, d.Rename("DEV-0002", strings.Repeat("x", maxNameLength+1)), ErrBadName)
	require.Nil(t, d.Rename("DEV-0002", strings.Repeat("ñ", maxNameLength)), "characters, not bytes")
	require.Nil(t, d.Rename("DEV-0002", "Rafa's phone"))
	assert.ErrorIs(t, d.Rename("DEV-0009", "x"), ErrNoDevice)

	require.Nil(t, d.SignOut("DEV-0001"))
	assert.ErrorIs(t, d.SignOut("DEV-0001"), ErrNoDevice)
	assert.False(t, d.Seen(first, "a"))
	assert.True(t, d.Seen(second, "b"), "the index follows the list")

	again, err := LoadDevices(path)
	require.Nil(t, err)
	list := again.List()
	require.Equal(t, 1, len(list))
	assert.Equal(t, "Rafa's phone", list[0].Name)
}

func TestDeviceName(t *testing.T) {
	cases := map[string]string{
		pixelUA: "Android · Chrome",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1":            "iPhone · Safari",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1":     "iPhone · Chrome",
		"Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0":                                                                               "Android · Firefox",
		"Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36": "Android · Samsung Internet",
		"Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0":                     "Android · Edge",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36":                                    "Windows · Chrome",
		"curl/8.5.0": "Unknown browser",
		"":           "Unknown browser",
	}
	for ua, want := range cases {
		assert.Equal(t, want, DeviceName(ua), "%q", ua)
	}
}

func TestPauseIsKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), "phone-access", "paused")
	p, err := LoadPause(path)
	require.Nil(t, err)
	assert.False(t, p.Paused())
	require.Nil(t, p.Set(true))
	again, err := LoadPause(path)
	require.Nil(t, err)
	assert.True(t, again.Paused(), "across restarts")
	require.Nil(t, again.Set(false))
	require.Nil(t, again.Set(false), "resuming twice is fine")
	again, err = LoadPause(path)
	require.Nil(t, err)
	assert.False(t, again.Paused())
}
