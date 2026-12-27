'use client';
import { useState } from 'react';
import { readDraft, saveDraft } from './drafts';

// Bind the setter to the originating editor. A late send in A cannot clear B.
export function useDraft(scope: string | null, field: string) {
  const key = scope ? scope + '.' + field : '';
  const [values, setValues] = useState(new Map<string, string>());
  const id = key || 'temporary.' + field;
  const value = values.get(id) ?? (key ? readDraft(key) : '');
  function update(text: string) {
    setValues((previous) => new Map(previous).set(id, text));
    if (key) saveDraft(key, text);
  }
  return [value, update] as const;
}
