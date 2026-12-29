// Tab-local, short-lived text only. Never store files, secrets, OTPs, or payment details.
const prefix = 'sellora.draft.';
export function readDraft(key: string) {
  try {
    const row = JSON.parse(sessionStorage.getItem(prefix + key) || 'null');
    if (row && row.until > Date.now() && typeof row.value === 'string') return row.value as string;
    sessionStorage.removeItem(prefix + key);
  } catch {
    /* Private browsing may disable storage. */
  }
  return '';
}

export function saveDraft(key: string, value: string) {
  try {
    if (!value) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, JSON.stringify({ value, until: Date.now() + 86400000 }));
  } catch {
    /* Text in the editor remains usable. */
  }
}

export function clearDrafts(role: 'seller' | 'admin') {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix + role + '.')) sessionStorage.removeItem(key);
    }
  } catch {
    /* No storage. */
  }
}
