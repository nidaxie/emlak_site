const key = 'yuva-agent-list';

export function readAgentListSearch() {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function saveAgentListSearch(search: string) {
  try {
    if (search) sessionStorage.setItem(key, search);
    else sessionStorage.removeItem(key);
  } catch {
    // The list still works when storage is unavailable.
  }
}

export function clearAgentListMemory() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Logout still completes when storage is unavailable.
  }
}
