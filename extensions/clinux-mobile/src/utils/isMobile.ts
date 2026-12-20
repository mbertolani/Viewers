/**
 * Detecta se a interface mobile deve ser usada.
 *
 * `?mobile=1|true` força a interface mobile e `?mobile=0|false` força a de desktop;
 * sem o parâmetro, detecta pelo user agent, pelo ponteiro "grosso" (toque) ou por
 * tela de toque pequena.
 *
 * A mesma regra está replicada em platform/app/public/config/clinux.js, que roda
 * antes do app e escolhe o layout e o hanging protocol — mantenha as duas iguais.
 */
export function detectMobileDevice(): boolean {
  try {
    const ua = (navigator.userAgent || navigator.vendor || '').toLowerCase();
    const isTouch = 'ontouchstart' in window;
    const isCoarse = !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) <= 820;
    const uaMobile = /android|iphone|ipad|ipod|windows phone|blackberry/.test(ua);
    return uaMobile || isCoarse || (isTouch && smallScreen);
  } catch {
    return false;
  }
}

export function isMobileUI(search: string = window.location.search): boolean {
  const param = (new URLSearchParams(search).get('mobile') || '').toLowerCase();
  if (param === '1' || param === 'true') {
    return true;
  }
  if (param === '0' || param === 'false') {
    return false;
  }
  return detectMobileDevice();
}
