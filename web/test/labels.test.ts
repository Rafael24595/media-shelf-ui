import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { CONSUMED_LABEL, CREATOR_LABEL, label, MEDIA_LABELS, MEDIA_SINGULAR } from '../src/core/labels.js';

// The media types of the schema the server is tested with, a copy of media-shelf's
// (compiled into web/.test-build/test/, hence the path).
const schemaFile = new URL('../../../testdata/project/schema/schema.json', import.meta.url);
const mediaTypes = Object.keys((JSON.parse(readFileSync(schemaFile, 'utf8')) as { media_types: object }).media_types);

describe('media type labels', () => {
  it('cover every media type of the schema', () => {
    assert.ok(mediaTypes.includes('technical_book'), 'the schema is at ADR-0018 or later');
    for (const media of mediaTypes) {
      for (const [name, labels] of Object.entries({ CREATOR_LABEL, CONSUMED_LABEL, MEDIA_LABELS, MEDIA_SINGULAR })) {
        assert.ok(labels[media], `${name} has no label for ${media}`);
      }
    }
  });

  it('call technical books as books', () => {
    assert.equal(MEDIA_LABELS.technical_book, 'Technical books');
    assert.equal(MEDIA_SINGULAR.technical_book, 'Technical book');
    assert.equal(label('technical_book', 'creator'), 'Author');
    assert.equal(label('technical_book', 'consumed'), 'Read');
  });
});
