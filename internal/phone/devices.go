package phone

import (
	"cmp"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// ErrNoDevice is returned for an id that names no phone signed in.
var ErrNoDevice = errors.New("no such phone")

// ErrBadName is returned for a name that is empty or too long.
var ErrBadName = fmt.Errorf("a phone's name has 1 to %d characters", maxNameLength)

const (
	keyBytes      = 32 // 256 bits
	maxNameLength = 60
	// seenEvery is how often, at most, the time a phone was last seen is written.
	seenEvery = time.Minute
)

// Device is a phone signed in (ADR-0034). The file keeps the SHA-256 of its key, never the
// key, so reading it lets no one in.
type Device struct {
	ID       string    `json:"id"`
	KeyHash  string    `json:"key_hash"`
	Name     string    `json:"name"`
	SignedIn time.Time `json:"signed_in"`
	LastSeen time.Time `json:"last_seen"`
	Address  string    `json:"address"`
}

// devicesFile is what devices.json holds: last is the number of the last id given, so an id
// is never given twice.
type devicesFile struct {
	Last    int      `json:"last"`
	Devices []Device `json:"devices"`
}

// Devices are the phones signed in, kept in a file.
type Devices struct {
	path string
	now  func() time.Time

	mu      sync.Mutex
	file    devicesFile
	byHash  map[string]int // key hash → index in file.Devices
	dirty   bool           // last seen times not written yet
	written time.Time
}

// LoadDevices reads the phones kept in path; none when the file is not there yet.
func LoadDevices(path string) (*Devices, error) {
	d := &Devices{path: path, now: time.Now}
	raw, err := os.ReadFile(path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		return nil, err
	default:
		if err := json.Unmarshal(raw, &d.file); err != nil {
			return nil, fmt.Errorf("reading %s: %w", path, err)
		}
	}
	d.index()
	return d, nil
}

func (d *Devices) index() {
	d.byHash = make(map[string]int, len(d.file.Devices))
	for i, dev := range d.file.Devices {
		d.byHash[dev.KeyHash] = i
	}
}

func hashKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

// Add signs a new phone in: it returns the key for its cookie. Its name is what its browser
// says it is (userAgent).
func (d *Devices) Add(userAgent, address string) (string, Device, error) {
	raw := make([]byte, keyBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", Device{}, err
	}
	key := hex.EncodeToString(raw)
	d.mu.Lock()
	defer d.mu.Unlock()
	now := d.now().UTC()
	d.file.Last++
	dev := Device{
		ID: fmt.Sprintf("DEV-%04d", d.file.Last), KeyHash: hashKey(key), Name: DeviceName(userAgent),
		SignedIn: now, LastSeen: now, Address: address,
	}
	d.file.Devices = append(d.file.Devices, dev)
	d.index()
	if err := d.write(); err != nil {
		d.file.Devices = d.file.Devices[:len(d.file.Devices)-1]
		d.file.Last--
		d.index()
		return "", Device{}, err
	}
	return key, dev, nil
}

// Seen tells whether a key is a signed-in phone's, and if so notes that it was seen now from
// address. The time is written at most once a minute.
func (d *Devices) Seen(key, address string) bool {
	if key == "" {
		return false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	i, ok := d.byHash[hashKey(key)]
	if !ok {
		return false
	}
	now := d.now().UTC()
	d.file.Devices[i].LastSeen = now
	d.file.Devices[i].Address = address
	d.dirty = true
	if now.Sub(d.written) >= seenEvery {
		_ = d.write() // the times seen are a note: a failed write is retried on the next request
	}
	return true
}

// List returns the phones, the last seen first.
func (d *Devices) List() []Device {
	d.mu.Lock()
	out := slices.Clone(d.file.Devices)
	d.mu.Unlock()
	slices.SortStableFunc(out, func(a, b Device) int {
		return cmp.Or(b.LastSeen.Compare(a.LastSeen), cmp.Compare(a.ID, b.ID))
	})
	return out
}

// Rename gives a phone the owner's name for it.
func (d *Devices) Rename(id, name string) error {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength {
		return ErrBadName
	}
	return d.change(func(list []Device) ([]Device, error) {
		i := slices.IndexFunc(list, func(dev Device) bool { return dev.ID == id })
		if i < 0 {
			return nil, ErrNoDevice
		}
		list[i].Name = name
		return list, nil
	})
}

// SignOut forgets a phone: its key lets it in no more.
func (d *Devices) SignOut(id string) error {
	return d.change(func(list []Device) ([]Device, error) {
		i := slices.IndexFunc(list, func(dev Device) bool { return dev.ID == id })
		if i < 0 {
			return nil, ErrNoDevice
		}
		return slices.Delete(list, i, i+1), nil
	})
}

// SignOutAll forgets every phone.
func (d *Devices) SignOutAll() error {
	return d.change(func([]Device) ([]Device, error) { return []Device{}, nil })
}

// change applies f to a copy of the list and keeps it once written.
func (d *Devices) change(f func([]Device) ([]Device, error)) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	before := d.file.Devices
	list, err := f(slices.Clone(before))
	if err != nil {
		return err
	}
	d.file.Devices = list
	if err := d.write(); err != nil {
		d.file.Devices = before
		return err
	}
	d.index()
	return nil
}

// Flush writes the times seen not written yet, as the server stops.
func (d *Devices) Flush() error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.dirty {
		return nil
	}
	return d.write()
}

// write keeps the file, through a temporary file so a failed write leaves the old one. The
// caller holds mu.
func (d *Devices) write() error {
	if d.file.Devices == nil {
		d.file.Devices = []Device{}
	}
	raw, err := json.MarshalIndent(d.file, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(d.path), 0o700); err != nil {
		return err
	}
	tmp := d.path + ".tmp"
	if err := os.WriteFile(tmp, append(raw, '\n'), 0o600); err != nil {
		return fmt.Errorf("keeping the phones: %w", err)
	}
	if err := os.Rename(tmp, d.path); err != nil {
		return fmt.Errorf("keeping the phones: %w", err)
	}
	d.dirty = false
	d.written = d.now()
	return nil
}

// DeviceName is a short name for a phone from what its browser says it is: "Android ·
// Chrome", "iPhone · Safari". A guess: any browser can say anything.
func DeviceName(userAgent string) string {
	has := func(s string) bool { return strings.Contains(userAgent, s) }
	system := ""
	switch {
	case has("iPhone"):
		system = "iPhone"
	case has("iPad"):
		system = "iPad"
	case has("Android"):
		system = "Android"
	case has("Windows"):
		system = "Windows"
	case has("Macintosh"):
		system = "Mac"
	case has("CrOS"):
		system = "ChromeOS"
	case has("Linux"):
		system = "Linux"
	}
	browser := ""
	switch { // the order matters: most browsers also say Chrome or Safari
	case has("SamsungBrowser/"):
		browser = "Samsung Internet"
	case has("EdgA/"), has("EdgiOS/"), has("Edg/"):
		browser = "Edge"
	case has("OPR/"), has("OPiOS/"):
		browser = "Opera"
	case has("Firefox/"), has("FxiOS/"):
		browser = "Firefox"
	case has("CriOS/"), has("Chrome/"):
		browser = "Chrome"
	case has("Safari/"):
		browser = "Safari"
	}
	switch {
	case system != "" && browser != "":
		return system + " · " + browser
	case system != "" || browser != "":
		return system + browser
	default:
		return "Unknown browser"
	}
}
