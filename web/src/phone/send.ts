// Sending the photos chosen on the phone (ADR-0033): the file inputs of Photos and of a
// review-queue entry share it.

import type { Photo } from '../core/api-types.js';
import { uploadPhotos } from '../components/photos.js';

// sendChosen sends the photos chosen in input, to folder and, for review/, the entry asked
// at that moment; then done gets the photos saved.
export function sendChosen(input: HTMLInputElement, folder: string, entry: () => string, done: (photos: Photo[]) => void): void {
  input.addEventListener('change', async () => {
    const files = [...(input.files || [])];
    input.value = ''; // the same photo can be chosen again
    done(await uploadPhotos(files, { folder, entry: entry() }));
  });
}
