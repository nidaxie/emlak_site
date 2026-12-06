const key = 'yuva-user-list';

export function readUserListSearch() {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function saveUserListSearch(search: string) {
  try {
    if (search) sessionStorage.setItem(key, search);
    else sessionStorage.removeItem(key);
  } catch {
    // The list still works when storage is unavailable.
  }
}

export function clearUserListMemory() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Logout still completes when storage is unavailable.
  }
}
