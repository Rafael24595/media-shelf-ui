// Package config resolves where the data files and the schema live (ADR-0002).
//
// Nothing about the data or schema location is hard-coded. Values come from, in order of
// precedence:
//
//  1. command-line flags (-data, -schema, -photos, -addr);
//  2. the configuration file given with -config;
//  3. the file named by the MEDIA_SHELF_UI_CONFIG environment variable;
//  4. config.json next to the executable;
//  5. <user config dir>/media-shelf-ui/config.json
//     (%AppData%\media-shelf-ui\config.json on Windows).
//
// Relative paths inside a configuration file are resolved against the file's own folder.
package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// EnvVar names the environment variable that may point to a configuration file.
const EnvVar = "MEDIA_SHELF_UI_CONFIG"

// DefaultLowCoverPixels is the default of low_cover_pixels: a scan of a DVD cover at 300 dpi
// is over 2000 px on its longer side, the covers found in Wikipedia 300–450 (ADR-0039).
const DefaultLowCoverPixels = 1000

// DefaultAddr is the listen address used when none is configured.
const DefaultAddr = "127.0.0.1:8737"

// Config holds the resolved settings.
type Config struct {
	DataDir     string `json:"data_dir"`               // folder with the CSV files
	SchemaFile  string `json:"schema_file"`            // path to schema.json
	PhotosDir   string `json:"photos_dir,omitempty"`   // optional photo folder (ADR-0006)
	ImagesDir   string `json:"images_dir,omitempty"`   // optional folder of item images, one folder per id (ADR-0015)
	Addr        string `json:"addr,omitempty"`         // listen address
	OpenBrowser *bool  `json:"open_browser,omitempty"` // open the browser on start (default true)
	LogDir      string `json:"log_dir,omitempty"`      // optional folder for log files (ADR-0010); console only when empty

	// Notifiers are the reviewers the owner can notify of a review request (ADR-0008).
	// None configured: the interface offers no notification at all.
	Notifiers []Notifier `json:"notifiers,omitempty"`

	// Sync publishes the data and fetches remote changes (ADR-0014). None configured: the
	// interface offers no syncing at all.
	Sync *Sync `json:"sync,omitempty"`

	// Covers chooses the cover sources of each media type (ADR-0016). None configured: the
	// interface offers no cover lookup at all.
	Covers *Covers `json:"covers,omitempty"`

	// Theme is the interface's theme when the browser has not chosen one (ADR-0024): system,
	// light or one of the files in web/static/css/themes/ (dark, win95, xp, aero…). Empty:
	// system.
	Theme string `json:"theme,omitempty"`

	// LowCoverPixels is the length of a cover's longer side under which its resolution counts
	// as low (ADR-0039). Zero or absent: DefaultLowCoverPixels.
	LowCoverPixels int `json:"low_cover_pixels,omitempty"`

	// PhoneAccess opens a limited, encrypted listener for a phone on the home network
	// (ADR-0033). None, or no address: off.
	PhoneAccess *PhoneAccess `json:"phone_access,omitempty"`

	Source string `json:"-"` // file the settings were read from ("" when only flags)
}

// PhoneAccess is the phone's listener (ADR-0033). Its code, certificate and key are not
// settings: the server keeps them in the folder phone-access next to the configuration file.
type PhoneAccess struct {
	Addr string `json:"addr,omitempty"` // e.g. 0.0.0.0:8738
}

// PhoneAccessOn tells whether the phone's listener is configured.
func (c *Config) PhoneAccessOn() bool { return c.PhoneAccess != nil && c.PhoneAccess.Addr != "" }

// Notifier is one way of telling a reviewer about a request: a command run without a shell
// ("{request}" in an argument is replaced by the request file's path; the request JSON is
// also sent on standard input) or an HTTP(S) URL the request JSON is POSTed to.
type Notifier struct {
	Name    string   `json:"name"`
	Command []string `json:"command,omitempty"`
	URL     string   `json:"url,omitempty"`
	Timeout int      `json:"timeout_seconds,omitempty"` // default 600 for commands, 15 for URLs
}

// TimeoutDuration returns the notifier's time limit.
func (n Notifier) TimeoutDuration() time.Duration {
	if n.Timeout > 0 {
		return time.Duration(n.Timeout) * time.Second
	}
	if len(n.Command) > 0 {
		return 10 * time.Minute
	}
	return 15 * time.Second
}

// Overrides are the values given on the command line.
type Overrides struct {
	ConfigFile string
	DataDir    string
	SchemaFile string
	PhotosDir  string
	Addr       string
}

// Candidates returns the configuration files that are looked for, in order.
func Candidates(explicit string) []string {
	var out []string
	if explicit != "" {
		return []string{explicit}
	}
	if env := os.Getenv(EnvVar); env != "" {
		return []string{env}
	}
	if exe, err := os.Executable(); err == nil {
		if real, err := filepath.EvalSymlinks(exe); err == nil {
			exe = real
		}
		out = append(out, filepath.Join(filepath.Dir(exe), "config.json"))
	}
	if dir, err := os.UserConfigDir(); err == nil {
		out = append(out, filepath.Join(dir, "media-shelf-ui", "config.json"))
	}
	return out
}

// Read loads one configuration file and resolves its relative paths.
func Read(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var c Config
	if err := json.Unmarshal(raw, &c); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	base := filepath.Dir(path)
	c.DataDir = resolve(base, c.DataDir)
	c.SchemaFile = resolve(base, c.SchemaFile)
	c.PhotosDir = resolve(base, c.PhotosDir)
	c.ImagesDir = resolve(base, c.ImagesDir)
	c.LogDir = resolve(base, c.LogDir)
	if err := checkNotifiers(c.Notifiers); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if err := checkSync(c.Sync); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if err := checkCovers(c.Covers); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if c.LowCoverPixels < 0 {
		return nil, fmt.Errorf("%s: low_cover_pixels must be positive", path)
	}
	if c.Sync != nil {
		c.Sync.Dir = resolve(base, c.Sync.Dir)
	}
	c.Source, _ = filepath.Abs(path)
	return &c, nil
}

func resolve(base, p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(base, p)
}

// Load finds and reads the configuration, then applies the command-line overrides.
// An explicitly named file (-config or the environment variable) must exist.
func Load(o Overrides) (*Config, error) {
	c := &Config{}
	explicit := o.ConfigFile != "" || os.Getenv(EnvVar) != ""
	for _, p := range Candidates(o.ConfigFile) {
		read, err := Read(p)
		if err == nil {
			c = read
			break
		}
		if !errors.Is(err, os.ErrNotExist) || explicit {
			return nil, err
		}
	}
	if o.DataDir != "" {
		c.DataDir, _ = filepath.Abs(o.DataDir)
	}
	if o.SchemaFile != "" {
		c.SchemaFile, _ = filepath.Abs(o.SchemaFile)
	}
	if o.PhotosDir != "" {
		c.PhotosDir, _ = filepath.Abs(o.PhotosDir)
	}
	if o.Addr != "" {
		c.Addr = o.Addr
	}
	if c.Addr == "" {
		c.Addr = DefaultAddr
	}
	return c, c.Check()
}

// ErrNotConfigured is returned when the data folder or the schema file is unknown.
var ErrNotConfigured = errors.New("data folder and schema file are not configured")

// Check verifies that the configured paths exist.
func (c *Config) Check() error {
	if c.DataDir == "" || c.SchemaFile == "" {
		return ErrNotConfigured
	}
	if st, err := os.Stat(c.DataDir); err != nil || !st.IsDir() {
		return fmt.Errorf("data folder not found: %s", c.DataDir)
	}
	if st, err := os.Stat(c.SchemaFile); err != nil || st.IsDir() {
		return fmt.Errorf("schema file not found: %s", c.SchemaFile)
	}
	return nil
}

func checkNotifiers(ns []Notifier) error {
	seen := map[string]bool{}
	for i, n := range ns {
		switch {
		case strings.TrimSpace(n.Name) == "":
			return fmt.Errorf("notifiers[%d]: name is required", i)
		case seen[n.Name]:
			return fmt.Errorf("notifiers: duplicate name %q", n.Name)
		case (len(n.Command) > 0) == (n.URL != ""):
			return fmt.Errorf("notifier %q: set exactly one of command or url", n.Name)
		case n.URL != "" && !strings.HasPrefix(n.URL, "http://") && !strings.HasPrefix(n.URL, "https://"):
			return fmt.Errorf("notifier %q: url must start with http:// or https://", n.Name)
		case n.Timeout < 0:
			return fmt.Errorf("notifier %q: timeout_seconds must be positive", n.Name)
		}
		seen[n.Name] = true
	}
	return nil
}

// PhotosOK reports whether the optional photo folder is set and exists. A missing photo
// folder is not an error: only the photo features are disabled (ADR-0006).
func (c *Config) PhotosOK() bool {
	if c.PhotosDir == "" {
		return false
	}
	st, err := os.Stat(c.PhotosDir)
	return err == nil && st.IsDir()
}

// PrepareImages makes sure the optional images folder exists, creating it when its parent
// does: a folder whose parent is missing is more likely a typo than a place to create.
func (c *Config) PrepareImages() error {
	if c.ImagesDir == "" {
		return nil
	}
	if st, err := os.Stat(c.ImagesDir); err == nil {
		if !st.IsDir() {
			return fmt.Errorf("images_dir is not a folder: %s", c.ImagesDir)
		}
		return nil
	}
	if st, err := os.Stat(filepath.Dir(c.ImagesDir)); err != nil || !st.IsDir() {
		return fmt.Errorf("images_dir: the folder that should contain it does not exist: %s", filepath.Dir(c.ImagesDir))
	}
	return os.Mkdir(c.ImagesDir, 0o755)
}

// LowCover is the longer side under which a cover's resolution is low (ADR-0039).
func (c *Config) LowCover() int {
	if c.LowCoverPixels > 0 {
		return c.LowCoverPixels
	}
	return DefaultLowCoverPixels
}

// ShouldOpenBrowser reports whether the browser must be opened on start.
func (c *Config) ShouldOpenBrowser() bool {
	return c.OpenBrowser == nil || *c.OpenBrowser
}

// Write saves a configuration file with absolute paths. It refuses to overwrite an
// existing file unless force is set.
func Write(path string, c *Config, force bool) error {
	if _, err := os.Stat(path); err == nil && !force {
		return fmt.Errorf("%s already exists (use -force to replace it)", path)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(raw, '\n'), 0o644)
}
