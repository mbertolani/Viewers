/** Toque que abre a série: curto e quase parado (arrastar é rolar a lista). */
export const TAP_MAX_MOVE_PX = 10;
export const TAP_MAX_MS = 600;
/** Depois de abrir pelo toque, ignora o clique que o navegador ainda possa gerar. */
export const CLICK_AFTER_TAP_MS = 800;

export type TouchPoint = { x: number; y: number; time: number };

/** O toque entre `start` e `end` foi um "tap" (não um arrasto nem um toque longo)? */
export function isTap(start: TouchPoint | null, end: TouchPoint | null): boolean {
  if (!start || !end) {
    return false;
  }
  const moved = Math.hypot(end.x - start.x, end.y - start.y);
  return moved <= TAP_MAX_MOVE_PX && end.time - start.time <= TAP_MAX_MS;
}

/**
 * displaySetInstanceUID da thumbnail tocada/clicada, ou null se o alvo não está
 * numa thumbnail ou está num controle interno dela (ex.: o menu "...").
 * As thumbnails do study browser têm id `thumbnail-<displaySetInstanceUID>`.
 */
export function thumbnailUIDFromTarget(target: Element | null): string | null {
  const thumbnail = target?.closest<HTMLElement>('[id^="thumbnail-"]');
  if (!thumbnail) {
    return null;
  }
  const innerControl = target.closest('button, [role="menuitem"]');
  if (innerControl && innerControl !== thumbnail && thumbnail.contains(innerControl)) {
    return null;
  }
  return thumbnail.id.slice('thumbnail-'.length) || null;
}
