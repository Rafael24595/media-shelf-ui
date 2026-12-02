// media-shelf-ui init and config: write and show the configuration (ADR-0002).

package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/schema"
)

func runInit(args []string) int {
	fs := flag.NewFlagSet("init", flag.ExitOnError)
	data := fs.String("data", "", "folder with the data CSV files (required)")
	schemaFile := fs.String("schema", "", "schema.json file (required)")
	photosDir := fs.String("photos", "", "photo folder (optional; the data repository's .source folder)")
	addr := fs.String("addr", "", "listen address (default "+config.DefaultAddr+")")
	out := fs.String("o", "", "configuration file to write (default: config.json next to the executable)")
	force := fs.Bool("force", false, "replace an existing configuration file")
	_ = fs.Parse(args) // ExitOnError: a wrong flag exits instead of returning
	if *data == "" || *schemaFile == "" {
		fmt.Fprintln(os.Stderr, "init needs -data and -schema")
		return 2
	}
	c := &config.Config{Addr: *addr}
	c.DataDir, _ = filepath.Abs(*data)
	c.SchemaFile, _ = filepath.Abs(*schemaFile)
	if *photosDir != "" {
		c.PhotosDir, _ = filepath.Abs(*photosDir)
	}
	if err := c.Check(); err != nil {
		fmt.Fprintln(os.Stderr, "ERROR  ", err)
		return 1
	}
	if c.PhotosDir != "" && !c.PhotosOK() {
		fmt.Fprintln(os.Stderr, "ERROR   photo folder not found:", c.PhotosDir)
		return 1
	}
	if _, err := schema.Load(c.SchemaFile); err != nil {
		fmt.Fprintln(os.Stderr, "ERROR  ", err)
		return 1
	}
	path := *out
	if path == "" {
		path = config.Candidates("")[0]
	}
	if err := config.Write(path, c, *force); err != nil {
		fmt.Fprintln(os.Stderr, "ERROR  ", err)
		return 1
	}
	fmt.Println("configuration written to", path)
	return 0
}

func runShowConfig(args []string) int {
	fs := flag.NewFlagSet("config", flag.ExitOnError)
	o := pathFlags(fs)
	_ = fs.Parse(args) // ExitOnError: a wrong flag exits instead of returning
	c, err := config.Load(*o)
	badCovers := false
	if c != nil {
		src := c.Source
		if src == "" {
			src = "(no configuration file; flags only)"
		}
		fmt.Println("source:     ", src)
		fmt.Println("data_dir:   ", c.DataDir)
		fmt.Println("schema_file:", c.SchemaFile)
		photos := orNone(c.PhotosDir)
		if c.PhotosDir != "" && !c.PhotosOK() {
			photos += "  (not found: photos disabled)"
		}
		fmt.Println("photos_dir: ", photos)
		fmt.Println("images_dir: ", orNone(c.ImagesDir))
		if finder, warnings, err := covers.New("", c.Covers, os.Getenv); err != nil {
			fmt.Println("covers:     ", err)
			badCovers = true
		} else {
			fmt.Println("covers:     ", coverSources(finder))
			for _, w := range warnings {
				fmt.Println("            ", w)
			}
		}
		syncDir := "(not configured)"
		if c.Sync != nil {
			syncDir = c.Sync.Dir
		}
		fmt.Println("sync:       ", syncDir)
		fmt.Println("addr:       ", c.Addr)
		fmt.Println("log_dir:    ", orNone(c.LogDir))
	}
	if err != nil {
		explainConfigError(err)
		return 1
	}
	if badCovers {
		return 1
	}
	return 0
}
