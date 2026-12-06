// Every text shown to the owner (Spanish). Code, comments and docs are English.

import { countryName } from './countries.js';

export const FIELD_LABELS: Record<string, string> = {
  id: 'Id', original_title: 'Título original', edition_title: 'Título de la edición', synopsis: 'Sinopsis',
  genre: 'Géneros', creator: 'Creador', formats: 'Formatos', release_date: 'Fecha de estreno',
  consumed: 'Consumido', condition: 'Estado', missing_items: 'Le falta', rating: 'Nota', tags: 'Etiquetas',
  notes: 'Notas', reviewed: 'Revisado', platform: 'Plataforma', isbn: 'ISBN', publisher: 'Editorial',
  pages: 'Páginas', series_type: 'Tipo', seasons: 'Temporadas', actors: 'Actores', countries: 'Países',
};

export const CREATOR_LABEL: Record<string, string> = { movie: 'Director/a', video_game: 'Estudio', book: 'Autor/a', series: 'Creador/a' };

export const CONSUMED_LABEL: Record<string, string> = { movie: 'Vista', video_game: 'Jugado', book: 'Leído', series: 'Vista' };

export const MEDIA_LABELS: Record<string, string> = { movie: 'Películas', video_game: 'Videojuegos', book: 'Libros', series: 'Series' };

export const MEDIA_SINGULAR: Record<string, string> = { movie: 'Película', video_game: 'Videojuego', book: 'Libro', series: 'Serie' };

export const REASON_LABELS: Record<string, string> = {
  unidentified: 'Sin identificar', ambiguous: 'Ambiguo', box_set_contents: 'Contenido de caja',
  needs_check: 'Comprobar', schema_gap: 'Fuera de esquema', needs_photo: 'Hace falta foto',
};

export const STATUS_LABELS: Record<string, string> = { open: 'Abierta', resolved: 'Resuelta', discarded: 'Descartada' };

export const MISSING_LABELS: Record<string, string> = {
  box: 'caja', manual: 'manual', cover_art: 'carátula', disc: 'disco', extra_disc: 'disco extra',
  slipcover: 'funda', inserts: 'insertos', code: 'código', dust_jacket: 'sobrecubierta', pages: 'páginas', other: 'otro',
};

// valueLabel is how a value of a list column is shown: missing items and countries by their
// Spanish names, anything else as it is.
export const valueLabel = (field: string, value: string): string =>
  field === 'missing_items' ? MISSING_LABELS[value] || value
    : field === 'countries' ? countryName(value)
      : value;

// label is how a column is called: creator and consumed depend on the media type.
export const label = (media: string | undefined, field: string): string =>
  field === 'creator' ? (media && CREATOR_LABEL[media]) || FIELD_LABELS.creator || field
    : field === 'consumed' ? (media && CONSUMED_LABEL[media]) || FIELD_LABELS.consumed || field
      : FIELD_LABELS[field] || field;

export const UNSAVED = 'Hay cambios sin guardar en la ficha. ¿Descartarlos?';

export const REQ_STATUS: Record<string, string> = { pending: 'Pendiente', in_progress: 'En curso', proposed: 'Propuesta lista', applied: 'Aplicada', rejected: 'Rechazada', failed: 'Fallida' };

export const REQ_KIND: Record<string, string> = { catalog: 'Catalogación', review: 'Revisión', other: 'Otro' };

export const OP_STATUS: Record<string, string> = { ok: '', conflict: 'Conflicto', invalid: 'No válida', applied: 'Aplicada', skipped: 'Omitida', not_selected: 'No seleccionada' };
