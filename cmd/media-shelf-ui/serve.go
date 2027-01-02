// media-shelf-ui serve: runs the web interface on 127.0.0.1.

package main

import (
	"context"
	"flag"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"

	"media-shelf-ui/internal/api"
	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/logging"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/remote"
	"media-shelf-ui/internal/store"
	"media-shelf-ui/web"
)

// shutdownGrace is how long in-flight requests get to finish once the server is asked to stop.
const shutdownGrace = 5 * time.Second

func runServe(args []string) int {
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	o := pathFlags(fs)
	fs.StringVar(&o.Addr, "addr", "", "listen address (keep it on 127.0.0.1)")
	noBrowser := fs.Bool("no-browser", false, "do not open the browser")
	_ = fs.Parse(args) // ExitOnError: a wrong flag exits instead of returning

	c, err := config.Load(*o)
	if err != nil {
		explainConfigError(err)
		pause()
		return 1
	}
	logDir, err := logging.Start(c.LogDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, "ERROR   cannot start the logger:", err)
		pause()
		return 1
	}
	// fail logs the reason, writes it out and keeps the console open on Windows.
	fail := func(format string, args ...any) int {
		log.Errorf(format, args...)
		logging.Stop()
		pause()
		return 1
	}

	ui, err := web.FS()
	if err != nil {
		return fail("%v", err)
	}
	st, err := store.New(c.DataDir, c.SchemaFile)
	if err != nil {
		return fail("%v", err)
	}
	if c.PhotosDir != "" && !c.PhotosOK() {
		log.Warningf("photo folder not found, photos disabled: %s", c.PhotosDir)
		c.PhotosDir = ""
	}
	if err := c.PrepareImages(); err != nil {
		log.Warningf("%v; item images disabled", err)
		c.ImagesDir = ""
	}
	finder, warnings, err := covers.New("media-shelf-ui/"+version+" (personal media catalog)", c.Covers, os.Getenv)
	if err != nil {
		return fail("covers: %v", err)
	}
	for _, w := range warnings {
		log.Warningf("covers: %s", w)
	}
	var syncer *remote.Remote // nil: no sync configured
	if c.Sync != nil {
		syncer = remote.New(*c.Sync)
	}
	library, gallery := photos.New(c.PhotosDir), images.New(c.ImagesDir)
	phoneOn, err := preparePhone(c)
	if err != nil {
		log.Warningf("%v; phone access disabled", err)
		phoneOn = nil
	}
	var phoneOpt api.PhoneAccess // a nil *phoneAccess would not be a nil interface
	if phoneOn != nil {
		phoneOpt = phoneOn
	}
	route := api.New(st, library, ui, api.Info{Version: version, DataDir: c.DataDir, SchemaFile: c.SchemaFile, PhotosDir: c.PhotosDir, ImagesDir: c.ImagesDir, ConfigFile: c.Source}, api.Options{Notifiers: c.Notifiers, Sync: syncer, Images: gallery, Covers: finder, Theme: c.Theme, Phone: phoneOpt, LowCover: c.LowCover(), Search: coverSearch(c)})

	log.Messagef("media-shelf-ui %s", version)
	log.Messagef("data:   %s", c.DataDir)
	log.Messagef("schema: %s", c.SchemaFile)
	log.Messagef("photos: %s", orNone(c.PhotosDir))
	log.Messagef("images: %s", orNone(c.ImagesDir))
	if c.ImagesDir != "" {
		log.Messagef("covers: %s", coverSources(finder))
	}
	log.Messagef("logs:   %s", orNone(logDir))
	if len(c.Notifiers) > 0 && c.PhotosDir != "" {
		names := []string{}
		for _, n := range c.Notifiers {
			names = append(names, n.Name)
		}
		log.Messagef("notifiers: %s", strings.Join(names, ", "))
	}

	// thumbnails of the photos and images added or changed by hand while it was stopped, made
	// in the background so the grids find them ready (ADR-0019)
	go warmThumbs(library, gallery)
	if moved, err := api.SweepReview(st, library); err != nil {
		log.Warningf("photos: review/ not swept: %v", err)
	} else if len(moved) > 0 {
		log.Messagef("photos: %d left review/, their entries closed (ADR-0079)", len(moved))
	}

	// Ctrl+C, and on Windows closing the console window (delivered as SIGTERM), stop the
	// server cleanly so the logger can write what it still holds.
	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	if phoneOn != nil {
		if err := servePhone(stop, phoneOn, route.Handler()); err != nil {
			log.Warningf("%v; phone access disabled", err)
		}
	}

	openUI := !*noBrowser && c.ShouldOpenBrowser()
	err = route.
		Context(stop).
		ShutdownTimeout(shutdownGrace).
		OnListen(func(addr net.Addr) {
			url := "http://" + addr.String() + "/"
			log.Messagef("open %s (Ctrl+C to stop)", url)
			if openUI {
				openBrowser(url)
			}
		}).
		Listen(c.Addr, router.WithReadHeaderTimeout(10*time.Second))
	if err != nil {
		return fail("%v", err)
	}
	log.Message("stopped")
	logging.Stop()
	return 0
}

// warmThumbs brings the thumbnails in line with the photos and images, saying how many are
// being made.
func warmThumbs(library *photos.Library, gallery *images.Gallery) {
	if n := library.WarmThumbs() + gallery.WarmThumbs(); n > 0 {
		log.Messagef("thumbnails: making %d in the background", n)
	}
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

// coverSources describes the cover sources of each media type, for the start-up log.
func coverSources(f *covers.Finder) string {
	if !f.Configured() {
		return "(not configured: no cover lookup)"
	}
	var parts []string
	for _, media := range []string{"movie", "series", "video_game", "book", "technical_book"} {
		names := f.Sources(media)
		if len(names) == 0 {
			names = []string{"none"}
		}
		parts = append(parts, media+"="+strings.Join(names, "+"))
	}
	return strings.Join(parts, "  ")
}

// coverSearch is the configured web search for a cover (nil: none, ADR-0046).
func coverSearch(c *config.Config) *config.CoverSearch {
	if c.Covers == nil {
		return nil
	}
	return c.Covers.Search
}
