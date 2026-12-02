// Every text shown to the owner (Spanish). Code, comments and docs are English.

export const FIELD_LABELS = {
  id: 'Id', original_title: 'Título original', edition_title: 'Título de la edición', synopsis: 'Sinopsis',
  genre: 'Géneros', creator: 'Creador', formats: 'Formatos', release_date: 'Fecha de estreno',
  consumed: 'Consumido', condition: 'Estado', missing_items: 'Le falta', rating: 'Nota', tags: 'Etiquetas',
  notes: 'Notas', reviewed: 'Revisado', platform: 'Plataforma', isbn: 'ISBN', publisher: 'Editorial',
  pages: 'Páginas', series_type: 'Tipo', seasons: 'Temporadas', actors: 'Actores',
};

export const CREATOR_LABEL = { movie: 'Director/a', video_game: 'Estudio', book: 'Autor/a', series: 'Creador/a' };

export const CONSUMED_LABEL = { movie: 'Vista', video_game: 'Jugado', book: 'Leído', series: 'Vista' };

export const MEDIA_LABELS = { movie: 'Películas', video_game: 'Videojuegos', book: 'Libros', series: 'Series' };

export const MEDIA_SINGULAR = { movie: 'Película', video_game: 'Videojuego', book: 'Libro', series: 'Serie' };

export const REASON_LABELS = {
  unidentified: 'Sin identificar', ambiguous: 'Ambiguo', box_set_contents: 'Contenido de caja',
  needs_check: 'Comprobar', schema_gap: 'Fuera de esquema', needs_photo: 'Hace falta foto',
};

export const STATUS_LABELS = { open: 'Abierta', resolved: 'Resuelta', discarded: 'Descartada' };

export const MISSING_LABELS = {
  box: 'caja', manual: 'manual', cover_art: 'carátula', disc: 'disco', extra_disc: 'disco extra',
  slipcover: 'funda', inserts: 'insertos', code: 'código', dust_jacket: 'sobrecubierta', pages: 'páginas', other: 'otro',
};

export const label = (media, field) =>
  field === 'creator' ? CREATOR_LABEL[media] || FIELD_LABELS.creator
    : field === 'consumed' ? CONSUMED_LABEL[media] || FIELD_LABELS.consumed
      : FIELD_LABELS[field] || field;

// The address bar is the source of truth for what is shown (ADR-0005):
//   /                              summary
//   /movies?formats=DVD&page=3     a collection with its filters, order, page and page size
//   /movies/MOV-0012?…             the same list with an item open in the drawer
//   /queue?status=all&reason=…     the review queue
//   /validate                      validation report
//   /photos                        photos: pending ones (with upload) and the rest (ADR-0007)
//   /proposals                     review requests and proposals to approve (ADR-0008)
// Parameters left out take their default value; invalid values are ignored.
export const UNSAVED = 'Hay cambios sin guardar en la ficha. ¿Descartarlos?';

export const REQ_STATUS = { pending: 'Pendiente', in_progress: 'En curso', proposed: 'Propuesta lista', applied: 'Aplicada', rejected: 'Rechazada', failed: 'Fallida' };

export const REQ_KIND = { catalog: 'Catalogación', review: 'Revisión', other: 'Otro' };

export const OP_STATUS = { ok: '', conflict: 'Conflicto', invalid: 'No válida', applied: 'Aplicada', skipped: 'Omitida', not_selected: 'No seleccionada' };
