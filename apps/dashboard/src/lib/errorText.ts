export type ErrorTextSegment =
  | { kind: 'text'; value: string }
  | { kind: 'link'; url: string; trailing: string };

const URL_PATTERN = /(https?:\/\/[^\s<>'"]+)/g;

export function splitErrorMessage(message: string): ErrorTextSegment[] {
  const segments: ErrorTextSegment[] = [];
  let lastIndex = 0;

  for (const match of message.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      segments.push({ kind: 'text', value: message.slice(lastIndex, start) });
    }

    let rawUrl = match[0];
    let trailing = '';
    while (rawUrl.length > 0 && /[.,;:!?\])]/.test(rawUrl[rawUrl.length - 1])) {
      trailing = rawUrl[rawUrl.length - 1] + trailing;
      rawUrl = rawUrl.slice(0, -1);
    }

    let isSafeUrl = false;
    try {
      const parsed = new URL(rawUrl);
      isSafeUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      isSafeUrl = false;
    }

    if (isSafeUrl) {
      segments.push({ kind: 'link', url: rawUrl, trailing });
    } else {
      segments.push({ kind: 'text', value: match[0] });
    }

    lastIndex = start + match[0].length;
  }

  if (lastIndex < message.length) {
    segments.push({ kind: 'text', value: message.slice(lastIndex) });
  }

  return segments;
}
