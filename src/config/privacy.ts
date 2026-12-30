export const PRIVACY_KEY = "cauce.privacy";

/** Script en <head> que aplica el modo privado antes de pintar (evita mostrar cifras un instante). */
export const PRIVACY_BOOT_SCRIPT = `try{if(localStorage.getItem("${PRIVACY_KEY}")==="on")document.documentElement.dataset.privacy="on"}catch(e){}`;
