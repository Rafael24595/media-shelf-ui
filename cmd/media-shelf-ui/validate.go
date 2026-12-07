// media-shelf-ui validate: checks the data folder against the schema.

package main

import (
	"flag"
	"fmt"
	"os"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/validate"
)

func runValidate(args []string) int {
	fs := flag.NewFlagSet("validate", flag.ExitOnError)
	o := pathFlags(fs)
	jsonOut := fs.Bool("json", false, "print the report as JSON")
	_ = fs.Parse(args) // ExitOnError: a wrong flag exits instead of returning
	c, err := config.Load(*o)
	if err != nil {
		explainConfigError(err)
		return 1
	}
	s, err := loadSchema(c)
	if err != nil {
		fmt.Fprintln(os.Stderr, "ERROR  ", err)
		return 1
	}
	rep := validate.Dir(s, c.DataDir)
	if *jsonOut {
		printJSON(rep)
	} else {
		printReport(rep)
	}
	if !rep.OK() {
		return 1
	}
	return 0
}

func printReport(rep *validate.Report) {
	for _, f := range rep.Files {
		switch {
		case f.IsQueue:
			fmt.Printf("%s: %d entr(ies), %d open\n", f.File, f.Rows, f.Open)
		case f.IsWishlist:
			fmt.Printf("%s: %d wish(es), %d wanted\n", f.File, f.Rows, f.Wanted)
		default:
			fmt.Printf("%s: %d row(s)\n", f.File, f.Rows)
		}
	}
	for _, e := range rep.Errors {
		fmt.Println("ERROR  ", e)
	}
	for _, w := range rep.Warnings {
		fmt.Println("WARNING", w)
	}
	fmt.Printf("\nschema %s: %d row(s), %d reviewed, %d error(s), %d warning(s)\n",
		rep.SchemaVersion, rep.Rows, rep.Reviewed, len(rep.Errors), len(rep.Warnings))
}
