import { describe, expect, it } from 'vitest';
import { splitErrorMessage } from './errorText';

describe('splitErrorMessage', () => {
  it('returns plain text segment when no URL is present', () => {
    expect(splitErrorMessage('Permission denied.')).toEqual([
      { kind: 'text', value: 'Permission denied.' },
    ]);
  });

  it('extracts Firestore index URL and preserves trailing punctuation', () => {
    const url =
      'https://console.firebase.google.com/v1/r/project/lodgelink-ac2ac/firestore/indexes?create_composite=abc123';
    const message = `The query requires an index. You can create it here: ${url}.`;

    expect(splitErrorMessage(message)).toEqual([
      { kind: 'text', value: 'The query requires an index. You can create it here: ' },
      { kind: 'link', url, trailing: '.' },
    ]);
  });

  it('ignores non-http(s) pseudo URLs', () => {
    expect(splitErrorMessage('Click javascript:alert(1) here')).toEqual([
      { kind: 'text', value: 'Click javascript:alert(1) here' },
    ]);
  });
});
