// Request and response bodies. The handlers encode these types and the OpenAPI documentation
// is generated from them (docs.go), so the documentation cannot drift from what is sent.

package api

import (
	"time"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/remote"
	"media-shelf-ui/internal/requests"
	"media-shelf-ui/internal/stats"
	"media-shelf-ui/internal/store"
	"media-shelf-ui/internal/validate"
)

// errorResponse is the body of every error answered by the API.
type errorResponse struct {
	Error   string           `json:"error" description:"incompatible, validation, conflict, not found, or the message itself"`
	Message string           `json:"message,omitempty" description:"details, for incompatible and conflict"`
	Issues  []validate.Issue `json:"issues,omitempty" description:"what failed, for incompatible and validation"`
}

// fieldsBody creates or changes a row or a review-queue entry.
type fieldsBody struct {
	Fields map[string]string `json:"fields" description:"column -> value; only the columns sent are changed"`
}

// reviewedBody marks rows as reviewed or not.
type reviewedBody struct {
	IDs   []string `json:"ids"`
	Value bool     `json:"value"`
}

// itemResponse answers a write to a row or a review-queue entry.
type itemResponse struct {
	Item    store.Item `json:"item"`
	Version string     `json:"version" description:"new file version, also in the ETag header"`
}

// wishlistResponse is the wishlist and the wanted wishes that are already owned.
type wishlistResponse struct {
	File    string              `json:"file"`
	Version string              `json:"version" description:"file version, also in the ETag header"`
	Items   []store.Item        `json:"items"`
	Owned   map[string][]string `json:"owned" description:"wanted wish id -> ids of the items with the same media type and title"`
}

// acquireBody is the item bought from a wish.
type acquireBody struct {
	Fields      map[string]string `json:"fields" description:"the new item: column -> value, without id"`
	ItemVersion string            `json:"item_version" description:"version of the data file of the wish's media type, read last"`
}

// acquireResponse is the item created and the wish closed.
type acquireResponse struct {
	Item        store.Item `json:"item"`
	ItemVersion string     `json:"item_version" description:"new version of the item's data file"`
	Wish        store.Item `json:"wish"`
	WishVersion string     `json:"wish_version" description:"new version of the wishlist, also in the ETag header"`
}

// queueItemResponse answers a change to a review-queue entry.
type queueItemResponse struct {
	Item    store.Item        `json:"item"`
	Version string            `json:"version" description:"new file version, also in the ETag header"`
	Moved   []string          `json:"moved" description:"photos moved to review/processed/"`
	Unbound map[string]string `json:"unbound" description:"photos no longer named after the entry: old name -> new name"`
}

// queuePatchBody changes an entry; unbind names photos named after it that are no longer
// its own, to be renamed so that no entry has them (ADR-0029).
type queuePatchBody struct {
	Fields map[string]string `json:"fields" description:"column -> value; only the columns sent are changed"`
	Unbind []string          `json:"unbind,omitempty" description:"photos named after the entry to rename, when its photo column does not list them"`
}

// reviewedResponse answers a change of the reviewed mark.
type reviewedResponse struct {
	Changed int    `json:"changed" description:"rows whose mark changed"`
	Version string `json:"version" description:"new file version, also in the ETag header"`
}

// photoListResponse lists the photos under the photo folder.
type photoListResponse struct {
	Configured bool           `json:"configured" description:"false when no photo folder is configured"`
	Photos     []photos.Photo `json:"photos"`
}

// skippedFile is an uploaded file that was not saved.
type skippedFile struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

// uploadResponse answers an upload: what was saved and what was not.
type uploadResponse struct {
	Photos  []photos.Photo `json:"photos"`
	Skipped []skippedFile  `json:"skipped"`
	Reused  []string       `json:"reused" description:"photos already in the folder with the same bytes, returned instead of a copy"`
}

// photoUse is an entry or a request that uses a photo.
type photoUse struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	Blocks bool   `json:"blocks,omitempty" description:"a request that still needs the photo: it cannot be deleted"`
}

// photoUsesResponse is what uses a photo, before deleting it (ADR-0037).
type photoUsesResponse struct {
	Entries      []photoUse `json:"entries" description:"entries whose photo column lists it: deleting it takes it out of them"`
	Requests     []photoUse `json:"requests" description:"requests that list it; the undecided ones block deleting it"`
	Blocked      bool       `json:"blocked"`
	Namesake     bool       `json:"namesake" description:"another photo, in another folder, has the same name: deleting this one leaves the entries as they are, as the name still is of a photo (ADR-0080)"`
	QueueVersion string     `json:"queue_version" description:"send it in If-Match to delete it"`
}

// trashResponse answers moving a photo to the trash.
type trashResponse struct {
	Trashed      photos.Trashed `json:"trashed"`
	Entries      []string       `json:"entries" description:"entries that no longer list it"`
	QueueVersion string         `json:"queue_version,omitempty"`
}

// trashListResponse lists the photos in the trash.
type trashListResponse struct {
	Photos []photos.Trashed `json:"photos"`
}

// trashPathBody names a photo of the trash, or a removed image (ADR-0041).
type trashPathBody struct {
	Path string `json:"path"`
	// As is the name an item's image goes back as, when the trash gave it another (an undo,
	// ADR-0066); empty, the trash's. The photos go back as theirs anyway.
	As string `json:"as,omitempty"`
}

// purgeResponse says how many photos were deleted for good.
type purgeResponse struct {
	Deleted int `json:"deleted"`
}

// requestListResponse lists the review requests.
type requestListResponse struct {
	Configured bool     `json:"configured" description:"false when no photo folder is configured"`
	Notifiers  []string `json:"notifiers" description:"names of the configured notifiers"`
	// ReviewLimit lets the UI tell a request nobody is working on any more from a slow review.
	ReviewLimit    int                 `json:"review_limit_seconds,omitempty" description:"longest time limit of the command notifiers: a reviewer run by one is stopped by then; absent when no notifier runs a command"`
	HeartbeatGrace int                 `json:"heartbeat_grace_seconds" description:"how long a reviewer that writes heartbeat_at may go without it before its request is stalled"`
	Requests       []*requests.Request `json:"requests"`
}

// requestCheckResponse is a request with a check of each proposed operation.
type requestCheckResponse struct {
	Request *requests.Request `json:"request"`
	Checks  []requests.Check  `json:"checks" description:"one per operation of a proposal; empty otherwise"`
}

// requestResponse is a request after a change.
type requestResponse struct {
	Request *requests.Request `json:"request"`
}

// appliedResponse answers the application of a proposal.
type appliedResponse struct {
	Request *requests.Request `json:"request"`
	Moved   []string          `json:"moved" description:"photos of a catalog request moved to pending/processed/"`
}

// requestBody creates a review request.
type requestBody struct {
	Kind     string   `json:"kind" description:"catalog, review, wish or other"`
	Photos   []string `json:"photos" description:"photo file names"`
	Entries  []string `json:"entries" description:"review-queue ids (REV-0000); wish ids (WSH-0000) for a wish request"`
	Note     string   `json:"note"`
	Notifier string   `json:"notifier" description:"name of a configured notifier"`
	RetryOf  string   `json:"retry_of,omitempty" description:"id of a failed request this one retries"`
}

// applyBody selects the operations of a proposal to apply.
type applyBody struct {
	Operations []int  `json:"operations" description:"indexes of the operations to apply"`
	Note       string `json:"note"`
}

// noteBody carries the owner's note.
type noteBody struct {
	Note string `json:"note"`
}

// syncResponse is the state of the data folder's sync (ADR-0014).
type syncResponse struct {
	Configured bool `json:"configured" description:"a sync is configured; false: the UI offers none"`
	remote.Status
}

// syncErrorResponse is the answer of a sync action whose command failed.
type syncErrorResponse struct {
	Error   string `json:"error" description:"sync failed"`
	Message string `json:"message" description:"the command that failed and the end of its output"`
	Undone  bool   `json:"undone" description:"the recover action ran: the folder is as it was before"`
}

// imageListResponse is the images of an item (ADR-0015).
type imageListResponse struct {
	Configured  bool                `json:"configured" description:"an images folder is configured; false: the UI shows no images"`
	Images      []images.Image      `json:"images" description:"cover first, then the rest by name; only files that are real images"`
	CoverLookup bool                `json:"cover_lookup" description:"a cover lookup is configured for the media type (ADR-0016); false: the UI does not offer it"`
	CoverSearch *config.CoverSearch `json:"cover_search,omitempty" description:"a web search for the cover, opened by hand: its name, its address with {query} and how it opens, in a tab or a window of a size (ADR-0046); absent: no link"`
	Deleted     string              `json:"deleted,omitempty" description:"after a removal: where the image went in the image trash, to undo it with /api/deleted-images/restore (ADR-0066)"`
}

// imageUploadResponse lists the images saved and the files rejected.
type imageUploadResponse struct {
	Images  []images.Image `json:"images"`
	Skipped []skippedFile  `json:"skipped"`
}

// coverCandidatesResponse is the covers found for an item, grouped by source (ADR-0016).
type coverCandidatesResponse struct {
	Groups []covers.Group `json:"groups" description:"one per source configured for the media type, in the configured order; empty when it has none. A source that failed has error set"`
}

// fetchBody names a candidate to download.
type fetchBody struct {
	URL   string `json:"url" description:"a candidate's url"`
	Cover bool   `json:"cover" description:"make it the cover"`
}

// thumbListResponse is the version of every cover thumbnail, by row id (ADR-0017).
type thumbListResponse struct {
	Thumbs map[string]string `json:"thumbs" description:"row id -> version of its cover thumbnail; only items whose cover can have one"`
}

// statsResponse answers GET /api/stats (ADR-0045).
type statsResponse struct {
	Computed  time.Time        `json:"computed" description:"when the figures were worked out"`
	ElapsedMS int64            `json:"elapsed_ms" description:"how long working them out took"`
	Data      []stats.DataFile `json:"data" description:"the files of the data folder, rows for CSV files"`
	Images    *imageStats      `json:"images,omitempty" description:"the item images; absent without images_dir"`
	Photos    *photoStats      `json:"photos,omitempty" description:"the photo folder; absent without photos_dir"`
}

// imageStats is the item images' part of statsResponse.
type imageStats struct {
	Gallery stats.Gallery `json:"gallery" description:"the images by id prefix, those shared with a photo, and the largest"`
	Thumbs  stats.Usage   `json:"thumbs" description:"the thumbnail cache (.thumbs): made again when needed"`
	Trash   stats.Usage   `json:"trash" description:"the removed images (.deleted, ADR-0041)"`
}

// photoStats is the photos' part of statsResponse.
type photoStats struct {
	Folders []stats.Folder `json:"folders" description:"each folder with files, hidden ones left out"`
	Thumbs  stats.Usage    `json:"thumbs" description:"the thumbnail cache (.thumbs)"`
	Trash   stats.Usage    `json:"trash" description:"the photo trash (.trash, ADR-0037)"`
}

// coverListResponse answers GET /api/covers (ADR-0039).
type coverListResponse struct {
	LowBelow int                     `json:"low_below" description:"a cover whose longer side is shorter is low resolution (low_cover_pixels)"`
	Covers   map[string]images.Cover `json:"covers" description:"row id -> its cover: file name, width and height as shown (0 when unreadable)"`
}

// deletedListResponse answers GET /api/deleted-images (ADR-0041).
type deletedListResponse struct {
	Images []images.Deleted `json:"images"`
}

// requestFileResponse answers GET /api/requests/{id}/file (ADR-0042).
type requestFileResponse struct {
	Text string `json:"text" description:"the file as it is on disk"`
}
