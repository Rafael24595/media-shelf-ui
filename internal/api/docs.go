// OpenAPI documentation of the routes, served by go-web at /swagger/ (ADR-0011). The payloads
// are the types the handlers encode (types.go).

package api

import (
	"encoding/json"
	"reflect"
	"time"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router/docs"
	"github.com/Rafael24595/go-web/router/docs/swagger"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/profile"
	"media-shelf-ui/internal/store"
	"media-shelf-ui/internal/validate"
)

// Tags group the routes in the Swagger page.
const (
	tagInstance = "instance"
	tagItems    = "items"
	tagQueue    = "queue"
	tagWishlist = "wishlist"
	tagPhotos   = "photos"
	tagRequests = "requests"
	tagSync     = "sync"
	tagImages   = "images"
	tagPhone    = "phone"
)

const (
	ifMatchNote   = " Send the version read last in the If-Match header; a stale one is 409 (conflict)."
	headerNote    = " Needs the X-Media-Shelf header (any value), which a page from another site cannot send."
	unchangedNote = " A request whose If-None-Match holds the ETag of the answer still current gets 304 and no body."
)

var (
	mediaParam   = docs.Parameter("media", "media type, as named in schema.json (movie, video_game, ...)")
	rowParam     = docs.Parameter("id", "row id (MOV-0012, ...)")
	entryParam   = docs.Parameter("id", "review-queue entry id (REV-0003)")
	wishParam    = docs.Parameter("id", "wish id (WSH-0003)")
	requestParam = docs.Parameter("id", "review request id (REQ-20261110-100000)")
	photoParam   = docs.Parameter("name", "photo file name, looked for in every subfolder")
	imageParam   = docs.Parameter("name", "image file name in the item's folder (cover.jpg, ...)")
	deviceParam  = docs.Parameter("id", "id of a phone signed in (DEV-0001)")
)

// documentation builds the viewer that serves the API documentation at /swagger/: the
// definition, the answers every /api route can give and the types go-web cannot describe
// precisely on its own.
func documentation(version string) *swagger.OpenAPI3Viewer {
	viewer := swagger.NewViewer()
	if err := viewer.Load(definition(version)); err != nil {
		log.Errorf("API documentation: %v", err) // definition only sets fields: it cannot fail today
	}

	// time.Time writes itself (MarshalJSON): without this it would be documented as any value
	viewer.DefineType(reflect.TypeFor[time.Time](), swagger.Schema{Type: "string", Format: "date-time"})
	viewer.RegisterGroup("/api", common)

	return viewer
}

// definition sets the part of the OpenAPI document that does not come from the routes.
func definition(version string) swagger.OpenAPI3ViewerOption {
	return func(d *swagger.OpenAPI3) error {
		d.Info = swagger.Info{
			Title:       "media-shelf-ui",
			Description: "Local API of the media-shelf web interface: data files, review queue, photos and review requests. Only answers requests addressed to localhost.",
			Version:     version,
		}
		d.Tags = []swagger.Tag{
			{Name: tagInstance, Description: "the running instance and its schema"},
			{Name: tagItems, Description: "rows of the data files (ADR-0001)"},
			{Name: tagQueue, Description: "the review queue (ADR-0006)"},
			{Name: tagWishlist, Description: "the titles the owner wants (ADR-0022)"},
			{Name: tagPhotos, Description: "the photo folder (ADR-0006, ADR-0007)"},
			{Name: tagRequests, Description: "review requests and proposals (ADR-0008)"},
			{Name: tagImages, Description: "the images of each item, one folder per id (ADR-0015)"},
			{Name: tagSync, Description: "publishing and downloading the data with the configured commands (ADR-0014)"},
			{Name: tagPhone, Description: "the phone's access on the home network, for the computer's panel (ADR-0033)"},
		}
		return nil
	}
}

// common are the answers any API route can give.
var common = docs.DocGroup{
	Responses: docs.DocResponses{
		docs.StatusForbidden:           docs.DocJsonPayload[errorResponse]("Host is not localhost (plain text), or a required header is missing"),
		docs.StatusInternalServerError: docs.DocJsonPayload[errorResponse]("unexpected error"),
	},
}

// syncErrors adds the answers of a sync action that could not run or failed.
func syncErrors(responses docs.DocResponses) docs.DocResponses {
	responses[docs.StatusNotFound] = docs.DocJsonPayload[errorResponse]("no sync is configured")
	responses[docs.StatusConflict] = docs.DocJsonPayload[errorResponse]("another action runs, nothing to publish, or local changes block downloading")
	responses[docs.StatusBadGateway] = docs.DocJsonPayload[syncErrorResponse]("a configured command failed; the message has its output")
	return responses
}

func errorsOf(responses docs.DocResponses, codes ...docs.StatusCode) docs.DocResponses {
	descriptions := map[docs.StatusCode]string{
		docs.StatusBadRequest:          "invalid request",
		docs.StatusNotFound:            "not found",
		docs.StatusConflict:            "the file changed since it was read",
		docs.StatusPreconditionFailed:  "the data folder needs a migration (incompatible)",
		docs.StatusUnprocessableEntity: "the data does not pass validation",
	}
	for _, c := range codes {
		responses[c] = docs.DocJsonPayload[errorResponse](descriptions[c])
	}
	return responses
}

var writeErrors = []docs.StatusCode{
	docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict,
	docs.StatusPreconditionFailed, docs.StatusUnprocessableEntity,
}

var (
	docInfo = docs.DocRoute{
		Description: "Version and configured paths of the running instance.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[Info]()},
	}
	docSchema = docs.DocRoute{
		Description: "schema.json, as it is on disk.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[json.RawMessage]("the schema")}, docs.StatusPreconditionFailed),
	}
	docManifest = docs.DocRoute{
		Description: "What the data folder's manifest says (shelf.json): its schema version, and what a migration made up (migrated, media-shelf ADR-0034), when well formed.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[validate.Manifest]("the manifest")}, docs.StatusPreconditionFailed),
	}
	docValidate = docs.DocRoute{
		Description: "Full validation report of the data folder.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[validate.Report]()},
	}

	docList = docs.DocRoute{
		Description: "Rows of a data file and the file version (also in the ETag header)." + unchangedNote,
		Tags:        docs.DocTags(tagItems),
		Parameters:  docs.DocOrderParameters{mediaParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[store.Collection]()}, docs.StatusNotFound),
	}
	docCreate = docs.DocRoute{
		Description: "Creates a row; the id is assigned by the server." + ifMatchNote,
		Tags:        docs.DocTags(tagItems),
		Parameters:  docs.DocOrderParameters{mediaParam},
		Request:     docs.DocJsonPayload[fieldsBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusCreated: docs.DocJsonPayload[itemResponse]()}, writeErrors...),
	}
	docReviewed = docs.DocRoute{
		Description: "Sets or clears the reviewed mark of several rows." + ifMatchNote,
		Tags:        docs.DocTags(tagItems),
		Parameters:  docs.DocOrderParameters{mediaParam},
		Request:     docs.DocJsonPayload[reviewedBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[reviewedResponse]()}, writeErrors...),
	}
	docUpdate = docs.DocRoute{
		Description: "Changes some fields of a row." + ifMatchNote,
		Tags:        docs.DocTags(tagItems),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam},
		Request:     docs.DocJsonPayload[fieldsBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[itemResponse]()}, writeErrors...),
	}

	docQueue = docs.DocRoute{
		Description: "Review-queue entries and the file version (also in the ETag header)." + unchangedNote,
		Tags:        docs.DocTags(tagQueue),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[store.Collection]()},
	}
	docCreateQueue = docs.DocRoute{
		Description: "Creates a review-queue entry." + ifMatchNote,
		Tags:        docs.DocTags(tagQueue),
		Request:     docs.DocJsonPayload[fieldsBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusCreated: docs.DocJsonPayload[itemResponse]()}, writeErrors...),
	}
	docUpdateQueue = docs.DocRoute{
		Description: "Changes an entry. Closing it moves its photos to review/processed/ once no open entry mentions them. unbind renames photos named after the entry that it no longer has, so that no entry has them (ADR-0029)." + ifMatchNote,
		Tags:        docs.DocTags(tagQueue),
		Parameters:  docs.DocOrderParameters{entryParam},
		Request:     docs.DocJsonPayload[queuePatchBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[queueItemResponse]()}, writeErrors...),
	}

	docWishlist = docs.DocRoute{
		Description: "Every wish, the file version (also in the ETag header) and the wanted wishes already owned." + unchangedNote,
		Tags:        docs.DocTags(tagWishlist),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[wishlistResponse]()},
	}
	docCreateWish = docs.DocRoute{
		Description: "Creates a wish; status, priority and created default to wanted, normal and today." + ifMatchNote,
		Tags:        docs.DocTags(tagWishlist),
		Request:     docs.DocJsonPayload[fieldsBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusCreated: docs.DocJsonPayload[itemResponse]()}, writeErrors...),
	}
	docUpdateWish = docs.DocRoute{
		Description: "Changes a wish. Closing it fills in closed; making it wanted again clears closed and acquired_id." + ifMatchNote,
		Tags:        docs.DocTags(tagWishlist),
		Parameters:  docs.DocOrderParameters{wishParam},
		Request:     docs.DocJsonPayload[fieldsBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[itemResponse]()}, writeErrors...),
	}
	docAcquireWish = docs.DocRoute{
		Description: "Creates the item bought from a wanted wish, in the wish's media type, and closes the wish as acquired with its id. Both are checked before either file is written." +
			" Send the wishlist's version in the If-Match header and the data file's in item_version; a stale one is 409 (conflict).",
		Tags:       docs.DocTags(tagWishlist),
		Parameters: docs.DocOrderParameters{wishParam},
		Request:    docs.DocJsonPayload[acquireBody](),
		Responses:  errorsOf(docs.DocResponses{docs.StatusCreated: docs.DocJsonPayload[acquireResponse]()}, writeErrors...),
	}

	docPhotoList = docs.DocRoute{
		Description: "Photos under the photo folder." + unchangedNote,
		Tags:        docs.DocTags(tagPhotos),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[photoListResponse]()},
	}
	docPhoto = docs.DocRoute{
		Description: "One photo, as an image.",
		Tags:        docs.DocTags(tagPhotos),
		Parameters:  docs.DocOrderParameters{photoParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the image")}, docs.StatusNotFound),
	}
	docPhotoThumb = docs.DocRoute{
		Description: "A photo's thumbnail: a JPEG fitting in 540×540, made when missing or stale (ADR-0019). For a photo that cannot be reduced (WebP, damaged), the photo itself.",
		Tags:        docs.DocTags(tagPhotos),
		Parameters:  docs.DocOrderParameters{photoParam},
		Query:       docs.DocParameters{"v": "optional: the photo's modification time, so a changed photo gets a new address"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusNotFound),
	}
	docPhotoUses = docs.DocRoute{
		Description: "What uses a photo, before deleting it (ADR-0037): the entries whose photo column lists it and the requests that list it; an undecided request blocks deleting it.",
		Tags:        docs.DocTags(tagPhotos),
		Parameters:  docs.DocOrderParameters{photoParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[photoUsesResponse]()}, docs.StatusNotFound),
	}
	docTrashPhoto = docs.DocRoute{
		Description: "Moves a photo to the trash (.trash/, ADR-0037), after taking it out of the entries that list it; not when another photo has the same name, which the entries keep (ADR-0080). 409 when an undecided request still needs it, or when the entries changed: send the queue_version of uses in If-Match." + headerNote,
		Tags:        docs.DocTags(tagPhotos),
		Parameters:  docs.DocOrderParameters{photoParam},
		Query:       docs.DocParameters{"folder": "optional: the folder of the photo (review/processed…), when photos in several folders share its name; without it, the first of that name"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[trashResponse]()}, docs.StatusNotFound, docs.StatusConflict),
	}
	docTrashList = docs.DocRoute{
		Description: "The photos in the trash, with the folder each was in (ADR-0037).",
		Tags:        docs.DocTags(tagPhotos),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[trashListResponse]()}),
	}
	docTrashFile = docs.DocRoute{
		Description: "A photo of the trash.",
		Tags:        docs.DocTags(tagPhotos),
		Query:       docs.DocParameters{"path": "its path in the trash, as the list gives it"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the photo")}, docs.StatusNotFound),
	}
	docTrashThumb = docs.DocRoute{
		Description: "The thumbnail of a photo of the trash; the photo itself when it cannot be reduced.",
		Tags:        docs.DocTags(tagPhotos),
		Query:       docs.DocParameters{"path": "its path in the trash, as the list gives it"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusNotFound),
	}
	docRestorePhoto = docs.DocRoute{
		Description: "Puts a photo of the trash back where it was, with its name; the entries it was taken out of do not get it back. 409 when a photo of that name is in the folders." + headerNote,
		Tags:        docs.DocTags(tagPhotos),
		Request:     docs.DocJsonPayload[trashPathBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[photos.Photo]()}, docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict),
	}
	docPurgePhoto = docs.DocRoute{
		Description: "Deletes a photo of the trash for good; without path, every one (empties the trash)." + headerNote,
		Tags:        docs.DocTags(tagPhotos),
		Query:       docs.DocParameters{"path": "optional: its path in the trash"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[purgeResponse]()}, docs.StatusNotFound),
	}
	docDeletedList = docs.DocRoute{
		Description: "The images removed from the items, in images_dir/.deleted/<id>/ (ADR-0041); none without images_dir.",
		Tags:        docs.DocTags(tagImages),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[deletedListResponse]()}),
	}
	docDeletedFile = docs.DocRoute{
		Description: "A removed image.",
		Tags:        docs.DocTags(tagImages),
		Query:       docs.DocParameters{"path": "<id>/<name>, as the list gives it"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the image")}, docs.StatusNotFound),
	}
	docDeletedThumb = docs.DocRoute{
		Description: "The thumbnail of a removed image; the image itself when it cannot be reduced.",
		Tags:        docs.DocTags(tagImages),
		Query:       docs.DocParameters{"path": "<id>/<name>, as the list gives it"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusNotFound),
	}
	docRestoreDeleted = docs.DocRoute{
		Description: "Puts a removed image back among its item's images, with its name, or as: the name it had, when the trash gave it another (an undo, ADR-0066). 409 when the item has an image of that name again, or a cover when it is one." + headerNote,
		Tags:        docs.DocTags(tagImages),
		Request:     docs.DocJsonPayload[trashPathBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[images.Image]()}, docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict),
	}
	docPurgeDeleted = docs.DocRoute{
		Description: "Deletes a removed image for good; without path, every one." + headerNote,
		Tags:        docs.DocTags(tagImages),
		Query:       docs.DocParameters{"path": "optional: <id>/<name>"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[purgeResponse]()}, docs.StatusNotFound),
	}
	docUpload = docs.DocRoute{
		Description: "Uploads photos to pending/ or review/. With entry, the names start with the entry id. A file with the same bytes as a photo already in the folder is not stored again: that photo is returned and listed in reused (ADR-0029). Needs the X-Media-Shelf header with the value upload. 201 when something was saved, 422 when nothing was.",
		Tags:        docs.DocTags(tagPhotos),
		Query: docs.DocParameters{
			"folder": "pending, review or wishlist (media-shelf ADR-0020)",
			"entry":  "optional: review-queue id the photos belong to (folder=review only)",
		},
		Files: docs.DocParameters{"files": "the photos (several parts with this name)"},
		Responses: errorsOf(docs.DocResponses{
			docs.StatusCreated:             docs.DocJsonPayload[uploadResponse]("saved and skipped files"),
			docs.StatusUnprocessableEntity: docs.DocJsonPayload[uploadResponse]("no file was saved"),
		}, docs.StatusBadRequest, docs.StatusNotFound),
	}

	docImageList = docs.DocRoute{
		Description: "The images of an item: cover first. Without images_dir, configured is false and the list is empty.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[imageListResponse]()}, docs.StatusNotFound),
	}
	docImage = docs.DocRoute{
		Description: "One image of an item.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam, imageParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the image")}, docs.StatusNotFound),
	}
	docImageThumb = docs.DocRoute{
		Description: "The thumbnail of an item's image: a JPEG fitting in 540×540, made when missing or stale (ADR-0019). For an image that cannot be reduced (WebP, damaged), the image itself.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam, imageParam},
		Query:       docs.DocParameters{"v": "optional: the image's modification time, so a changed image gets a new address"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusNotFound),
	}
	docImageUpload = docs.DocRoute{
		Description: "Uploads images of an item; with cover=true the first one saved becomes the cover. Needs the X-Media-Shelf header with the value upload. 201 when something was saved, 422 when nothing was.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam},
		Query:       docs.DocParameters{"cover": "optional: true to make the first image saved the cover"},
		Files:       docs.DocParameters{"files": "the images (several parts with this name)"},
		Responses: errorsOf(docs.DocResponses{
			docs.StatusCreated:             docs.DocJsonPayload[imageUploadResponse]("saved and skipped files"),
			docs.StatusUnprocessableEntity: docs.DocJsonPayload[imageUploadResponse]("no file was saved"),
		}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	// versionNote explains ?v= on the image actions (ADR-0047).
	versionNote   = "optional: the image's modification time in milliseconds, as listed; the action is refused when the image of that name is another"
	docImageCover = docs.DocRoute{
		Description: "Makes an image the cover; the previous cover stays as a related image. 409 when the image of that name is not the one at v (ADR-0047)." + headerNote,
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam, imageParam},
		Query:       docs.DocParameters{"v": versionNote},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[images.Image]()}, docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict),
	}
	docImageRemove = docs.DocRoute{
		Description: "Removes an image: it is moved to images_dir/.deleted/<id>/, not deleted; deleted says where, to undo it. 409 when the image of that name is not the one at v (ADR-0047)." + headerNote,
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam, imageParam},
		Query:       docs.DocParameters{"v": versionNote},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[imageListResponse]()}, docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict),
	}

	docImageFetch = docs.DocRoute{
		Description: "Downloads a cover candidate the owner accepted into the item's images; only the sources' image addresses are accepted." + headerNote,
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam},
		Request:     docs.DocJsonPayload[fetchBody](),
		Responses: errorsOf(docs.DocResponses{
			docs.StatusCreated:    docs.DocJsonPayload[images.Image](),
			docs.StatusBadGateway: docs.DocJsonPayload[errorResponse]("the source failed or did not answer an image"),
		}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docCoverCandidates = docs.DocRoute{
		Description: "Looks up covers for an item in the sources configured for its media type, grouped by source; no groups when it has none. Nothing is saved.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{mediaParam, rowParam},
		Responses: errorsOf(docs.DocResponses{
			docs.StatusOK:         docs.DocJsonPayload[coverCandidatesResponse](),
			docs.StatusBadGateway: docs.DocJsonPayload[errorResponse]("every source failed"),
		}, docs.StatusNotFound),
	}
	docStats = docs.DocRoute{
		Description: "What the data takes on disk, worked out when asked (ADR-0045): the data files with their rows, the item images by id prefix with the largest, the photos by folder, the thumbnail caches and the trash.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[statsResponse]()}),
	}
	docProfile = docs.DocRoute{
		Description: "The owner's taste profile, worked out of the collection when asked (ADR-0078): per media type, how much more often than the average each genre, creator, decade and the like goes with a favourite. The same data gives the same bytes.",
		Tags:        docs.DocTags(tagInstance),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[profile.Profile]()}),
	}
	docCoverList = docs.DocRoute{
		Description: "Every cover with its size, by row id, and the longer side under which a cover is low resolution (ADR-0039); no covers without images_dir.",
		Tags:        docs.DocTags(tagImages),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[coverListResponse]()}),
	}
	docThumbList = docs.DocRoute{
		Description: "The version of every cover thumbnail, by row id (ADR-0017); empty without images_dir.",
		Tags:        docs.DocTags(tagImages),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[thumbListResponse]()}),
	}
	docPhone = docs.DocRoute{
		Description: "Whether the phone's listener is on, the addresses to open on the phone, the code, the certificate's fingerprint, whether the access is paused and the phones signed in, the last seen first (ADR-0034). The computer's only.",
		Tags:        docs.DocTags(tagPhone),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}),
	}
	docPhoneRenew = docs.DocRoute{
		Description: "Makes a new code: the old one lets no new phone in; the phones signed in stay in (ADR-0034)." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusNotFound),
	}
	docPhoneQR = docs.DocRoute{
		Description: "The QR code (SVG) of an address with the code in its fragment, to open it from the phone's camera.",
		Tags:        docs.DocTags(tagPhone),
		Query:       docs.DocParameters{"address": "one of the addresses of GET /api/phone"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the QR code")}, docs.StatusNotFound),
	}
	docPhonePause = docs.DocRoute{
		Description: "Pauses the phone's access: its listener answers every request with 503 until resumed, across restarts (ADR-0034)." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusNotFound),
	}
	docPhoneResume = docs.DocRoute{
		Description: "Resumes the phone's access." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusNotFound),
	}
	docPhoneRename = docs.DocRoute{
		Description: "Gives a phone signed in the owner's name for it (1 to 60 characters)." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Parameters:  docs.DocOrderParameters{deviceParam},
		Request:     docs.DocJsonPayload[renameBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docPhoneSignOut = docs.DocRoute{
		Description: "Signs a phone out: its key lets it in no more, and it has to give the code again." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Parameters:  docs.DocOrderParameters{deviceParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusNotFound),
	}
	docPhoneSignOutAll = docs.DocRoute{
		Description: "Signs every phone out." + headerNote,
		Tags:        docs.DocTags(tagPhone),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[phoneResponse]()}, docs.StatusNotFound),
	}
	docThumb = docs.DocRoute{
		Description: "The thumbnail of an item's cover (JPEG, made when missing or stale). Asked with ?v=<version> it may be cached for good.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{rowParam},
		Query:       docs.DocParameters{"v": "the version from /api/thumbs"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docListThumb = docs.DocRoute{
		Description: "The small thumbnail of an item's cover, for the phone's list and its copy offline (ADR-0059): 240 px at most. Asked with ?v=<version> it may be cached for good.",
		Tags:        docs.DocTags(tagImages),
		Parameters:  docs.DocOrderParameters{rowParam},
		Query:       docs.DocParameters{"v": "the version from /api/thumbs"},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocText("the thumbnail")}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docCoverPreview = docs.DocRoute{
		Description: "A candidate's image, passed on by the server (only the sources' image addresses).",
		Tags:        docs.DocTags(tagImages),
		Query:       docs.DocParameters{"url": "the candidate's url or thumb"},
		Responses: errorsOf(docs.DocResponses{
			docs.StatusOK:         docs.DocText("the image"),
			docs.StatusBadGateway: docs.DocJsonPayload[errorResponse]("the source failed or did not answer an image"),
		}, docs.StatusBadRequest, docs.StatusNotFound),
	}

	docRequestList = docs.DocRoute{
		Description: "Review requests and the names of the configured notifiers." + unchangedNote,
		Tags:        docs.DocTags(tagRequests),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[requestListResponse]()},
	}
	docRequestFile = docs.DocRoute{
		Description: "A request's file as it is on disk, to read one that cannot be read as a request (ADR-0042). Read only.",
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[requestFileResponse]()}, docs.StatusNotFound),
	}
	docRequestGet = docs.DocRoute{
		Description: "One request, with a check of each operation of its proposal against the current data.",
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[requestCheckResponse]()}, docs.StatusNotFound),
	}
	docRequestCreate = docs.DocRoute{
		Description: "Creates a request and notifies the chosen reviewer in the background. A catalog request for photos, or a review request for entries, that an active request of the same kind already has is refused with 409 (ADR-0038)." + headerNote,
		Tags:        docs.DocTags(tagRequests),
		Request:     docs.DocJsonPayload[requestBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusCreated: docs.DocJsonPayload[requestResponse]()}, docs.StatusBadRequest, docs.StatusNotFound, docs.StatusConflict),
	}
	docRequestApply = docs.DocRoute{
		Description: "Applies the selected operations of a proposal through the store." + headerNote,
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Request:     docs.DocJsonPayload[applyBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[appliedResponse]()}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docRequestReject = docs.DocRoute{
		Description: "Rejects a request." + headerNote,
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Request:     docs.DocJsonPayload[noteBody](),
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[requestResponse]()}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docRequestAbandon = docs.DocRoute{
		Description: "Marks failed a request left with its reviewer (pending or in progress) for longer than review_limit_seconds, so it can be retried or deleted; refused within the limit." + headerNote,
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[requestResponse]()}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docRequestDelete = docs.DocRoute{
		Description: "Deletes a closed request (applied, rejected or failed)." + headerNote,
		Tags:        docs.DocTags(tagRequests),
		Parameters:  docs.DocOrderParameters{requestParam},
		Responses:   errorsOf(docs.DocResponses{docs.StatusNoContent: docs.DocText("deleted")}, docs.StatusBadRequest, docs.StatusNotFound),
	}
	docSyncStatus = docs.DocRoute{
		Description: "Whether the data folder can be synced, its local changes, and the remote changes seen at the last check.",
		Tags:        docs.DocTags(tagSync),
		Responses:   docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[syncResponse]()},
	}
	docSyncCheck = docs.DocRoute{
		Description: "Looks at the remote for changes not downloaded (may use the network)." + headerNote,
		Tags:        docs.DocTags(tagSync),
		Responses:   syncErrors(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[syncResponse]()}),
	}
	docSyncPublish = docs.DocRoute{
		Description: "Publishes the local changes; the data must pass validation, and writes are refused meanwhile." + headerNote,
		Tags:        docs.DocTags(tagSync),
		Responses:   syncErrors(errorsOf(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[syncResponse]()}, docs.StatusUnprocessableEntity)),
	}
	docSyncPull = docs.DocRoute{
		Description: "Downloads the remote changes, only when there are no local ones; reads and writes wait meanwhile." + headerNote,
		Tags:        docs.DocTags(tagSync),
		Responses:   syncErrors(docs.DocResponses{docs.StatusOK: docs.DocJsonPayload[syncResponse]()}),
	}
)
