/** Normalización de texto sin dependencias de Node (usable en cliente y servidor). */
export function normalizeDescription(description: string): string {
  return description
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\d{4,}/g, " ") // folios, referencias y números de autorización
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
