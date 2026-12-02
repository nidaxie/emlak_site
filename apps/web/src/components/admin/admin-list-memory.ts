const prefix = 'yuva-admin-list:';

type Memory<T> = {
  search: string;
  state?: T;
};

function read<T>(section: string): Memory<T> | null {
  try {
    const raw = sessionStorage.getItem(prefix + section);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Memory<T>;
    return parsed && typeof parsed.search === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveAdminList<T>(section: string, search: string, state?: T) {
  try {
    sessionStorage.setItem(prefix + section, JSON.stringify({ search, state }));
  } catch {
    // The list still works when storage is unavailable.
  }
}

export function markAdminDetail(section: string) {
  try {
    sessionStorage.setItem(prefix + 'return', section);
  } catch {
    // Returning without the marker falls back to the plain list.
  }
}

export function takeAdminListState<T>(section: string): T | null {
  try {
    if (sessionStorage.getItem(prefix + 'return') !== section) return null;
    sessionStorage.removeItem(prefix + 'return');
    return read<T>(section)?.state ?? null;
  } catch {
    return null;
  }
}

export function clearAdminListMemory() {
  try {
    const keys: string[] = [];

    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }

    keys.forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Filters fall back to the current URL when storage cannot be cleared.
  }
}

export function adminReturnHref(section: string, fallbackPath: string) {
  const search = read(section)?.search ?? '';
  const query = search.replace(/^\?/, '');
  return query ? `${fallbackPath}?${query}` : fallbackPath;
}
