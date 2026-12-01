// Package csvio reads and writes the media-shelf CSV files (UTF-8 without BOM, comma,
// minimal quoting, LF line endings) and writes them atomically.
package csvio

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"os"
	"path/filepath"
	"strconv"
)

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

// Record is one data line with its line number in the file (1 = header).
type Record struct {
	Line   int
	Fields []string
}

// File is a parsed CSV file.
type File struct {
	Header  []string
	Records []Record
	HasBOM  bool
	Version string // changes whenever the file changes on disk
}

// Version returns a token identifying the current state of a file: modification time plus
// a hash of the content, so any change is detected even within the same clock tick.
func Version(path string) (string, error) {
	st, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return versionOf(raw, st.ModTime().UnixNano()), nil
}

func versionOf(raw []byte, mtime int64) string {
	h := fnv.New64a()
	h.Write(raw)
	return strconv.FormatInt(mtime, 36) + "-" + strconv.FormatUint(h.Sum64(), 36)
}

// Read parses a CSV file. A file with no header returns an empty File and no error.
func Read(path string) (*File, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	v, err := Version(path)
	if err != nil {
		return nil, err
	}
	f, err := Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", filepath.Base(path), err)
	}
	f.Version = v
	return f, nil
}

// Parse parses CSV bytes.
func Parse(raw []byte) (*File, error) {
	f := &File{}
	if bytes.HasPrefix(raw, utf8BOM) {
		f.HasBOM = true
		raw = raw[len(utf8BOM):]
	}
	r := csv.NewReader(bytes.NewReader(raw))
	r.FieldsPerRecord = -1
	first := true
	for {
		fields, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		line, _ := r.FieldPos(0)
		if first {
			f.Header = fields
			first = false
			continue
		}
		f.Records = append(f.Records, Record{Line: line, Fields: fields})
	}
	return f, nil
}

// Encode serializes a header and rows as CSV (minimal quoting, LF).
func Encode(header []string, rows [][]string) ([]byte, error) {
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	if err := w.Write(header); err != nil {
		return nil, err
	}
	if err := w.WriteAll(rows); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// WriteAtomic writes data to path through a temporary file in the same directory and a
// rename, so readers never see a half-written file.
func WriteAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	// nothing left behind when it fails; a no-op once renamed
	defer func() { _ = os.Remove(tmpName) }()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close() // the write error is the one reported
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close() // the sync error is the one reported
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}
