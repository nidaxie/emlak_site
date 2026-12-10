const userKey = 'yuva-user-list';
const developerKey = 'yuva-developer-list';

export function readUserListSearch(developer = false) {
  try {
    return sessionStorage.getItem(developer ? developerKey : userKey) ?? '';
  } catch {
    return '';
  }
}

export function saveUserListSearch(search: string, developer = false) {
  const key = developer ? developerKey : userKey;
  try {
    if (search) sessionStorage.setItem(key, search);
    else sessionStorage.removeItem(key);
  } catch {
    // The list still works when storage is unavailable.
  }
}

export function clearUserListMemory() {
  try {
    sessionStorage.removeItem(userKey);
    sessionStorage.removeItem(developerKey);
  } catch {
    // Logout still completes when storage is unavailable.
  }
}
