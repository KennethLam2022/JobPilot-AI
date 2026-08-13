export function normalizeDocumentText(value: string) {
  return value
    .replace(/!\[[^\]]*\]\([^\n]*\)/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function hasUsableDocumentText(value: string) {
  const compact = normalizeDocumentText(value).replace(/\s/g, "");
  return compact.length >= 40 && /[\p{L}\p{N}]/u.test(compact);
}
