//go:build !windows

package main

import (
	"fmt"
	"os"
	"syscall"
)

// linkCount is how many names a file has: more than one for a hard link.
func linkCount(path string) (uint64, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return 0, err
	}
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, fmt.Errorf("%s: cannot read its links", path)
	}
	return uint64(st.Nlink), nil
}
