// Command media-shelf-ui serves the media-shelf web interface and validates the data files.
//
// Usage:
//
//	media-shelf-ui [serve]  [-config FILE] [-data DIR] [-schema FILE] [-addr HOST:PORT] [-no-browser]
//	media-shelf-ui validate [-config FILE] [-data DIR] [-schema FILE] [-json]
//	media-shelf-ui init     -data DIR -schema FILE [-addr HOST:PORT] [-o FILE] [-force]
//	media-shelf-ui config   [-config FILE]
//	media-shelf-ui version
//
// Where the data and the schema live is never assumed: see internal/config (ADR-0002).
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"runtime"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/schema"
)

var version = "dev"

func main() {
	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 {
		switch args[0] {
		case "serve", "validate", "init", "config", "version", "help", "-h", "--help":
			cmd, args = args[0], args[1:]
		}
	}
	switch cmd {
	case "validate":
		os.Exit(runValidate(args))
	case "init":
		os.Exit(runInit(args))
	case "config":
		os.Exit(runShowConfig(args))
	case "version":
		fmt.Println("media-shelf-ui", version)
	case "help", "-h", "--help":
		usage()
	default:
		os.Exit(runServe(args))
	}
}

func usage() {
	fmt.Print(`media-shelf-ui — web interface and validator for a media-shelf inventory

  media-shelf-ui [serve]  [-config FILE] [-data DIR] [-schema FILE] [-photos DIR] [-addr HOST:PORT] [-no-browser]
  media-shelf-ui validate [-config FILE] [-data DIR] [-schema FILE] [-json]
  media-shelf-ui init     -data DIR -schema FILE [-photos DIR] [-addr HOST:PORT] [-o FILE] [-force]
  media-shelf-ui config   [-config FILE]     show the configuration in use and where it comes from
  media-shelf-ui version

Configuration (first match wins; flags override it):
  -config FILE, $` + config.EnvVar + `, config.json next to the executable,
  <user config dir>/media-shelf-ui/config.json
`)
}

// pathFlags registers the flags shared by serve, validate and config.
func pathFlags(fs *flag.FlagSet) *config.Overrides {
	o := &config.Overrides{}
	fs.StringVar(&o.ConfigFile, "config", "", "configuration file")
	fs.StringVar(&o.DataDir, "data", "", "folder with the data CSV files (overrides the configuration)")
	fs.StringVar(&o.SchemaFile, "schema", "", "schema.json file (overrides the configuration)")
	fs.StringVar(&o.PhotosDir, "photos", "", "photo folder, optional (overrides the configuration)")
	return o
}

func explainConfigError(err error) {
	fmt.Fprintln(os.Stderr, "ERROR  ", err)
	if errors.Is(err, config.ErrNotConfigured) {
		fmt.Fprintln(os.Stderr, "\nCreate a configuration with:\n  media-shelf-ui init -data <folder with the CSV files> -schema <path to schema.json>")
		fmt.Fprintln(os.Stderr, "or pass -data and -schema. Files looked for:")
		for _, c := range config.Candidates("") {
			fmt.Fprintln(os.Stderr, "  ", c)
		}
	}
}

func loadSchema(c *config.Config) (*schema.Schema, error) {
	return schema.Load(c.SchemaFile)
}

func orNone(s string) string {
	if s == "" {
		return "(not configured)"
	}
	return s
}

// pause keeps the console window open on Windows when the program was started by
// double-click and fails at startup, so the message can be read.
func pause() {
	if runtime.GOOS == "windows" {
		fmt.Println("Press Enter to exit.")
		_, _ = fmt.Scanln() // only waits for Enter
	}
}

func printJSON(v any) {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}
