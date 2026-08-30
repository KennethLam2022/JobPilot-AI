type SearchResult = { id?: string; url: string };

export function hasRepeatedSearchResults<T extends SearchResult>(previous: T[], next: T[]) {
  if (!previous.length || previous.length !== next.length) return false;
  return previous.every((item, index) => (item.id || item.url) === (next[index].id || next[index].url));
}
