export interface ChunkOptions {
  /** Target maximum length of a chunk, in characters. */
  chunkSize?: number;
  /** Characters repeated from the end of a chunk into the next one. */
  overlap?: number;
}

export interface TextChunk {
  /** Zero-based position of the chunk inside the document. */
  index: number;
  content: string;
}

const DEFAULT_CHUNK_SIZE = 800;
const DEFAULT_OVERLAP = 150;

/**
 * Splits text into retrieval-sized chunks.
 *
 * The text is split into paragraphs first; paragraphs longer than
 * `chunkSize` are split on sentence boundaries and, as a last resort, on
 * word boundaries. Consecutive chunks share `overlap` characters so a fact
 * that straddles a boundary is still retrievable from both sides.
 */
export function chunkText(
  raw: string,
  options: ChunkOptions = {},
): TextChunk[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlap = options.overlap ?? DEFAULT_OVERLAP;

  if (chunkSize <= 0) {
    throw new Error('chunkSize must be greater than 0');
  }
  if (overlap < 0 || overlap >= chunkSize) {
    throw new Error('overlap must be between 0 and chunkSize (exclusive)');
  }

  const text = normalize(raw);
  if (!text) {
    return [];
  }

  const pieces: string[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    pieces.push(...toPieces(paragraph.trim(), chunkSize));
  }

  const contents: string[] = [];
  let current = '';

  for (const piece of pieces) {
    const candidate = current ? `${current}\n\n${piece}` : piece;
    if (candidate.length <= chunkSize) {
      current = candidate;
      continue;
    }

    contents.push(current);
    const carry = tailWithWordBoundary(current, overlap);
    current = carry ? `${carry}\n\n${piece}` : piece;
    // The carried tail plus the new piece can still exceed the limit when a
    // single piece is close to `chunkSize`; drop the tail in that case.
    if (current.length > chunkSize) {
      current = piece;
    }
  }

  if (current) {
    contents.push(current);
  }

  return contents.map((content, index) => ({ index, content }));
}

/** Normalizes newlines and collapses runs of blank lines. */
function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Splits one paragraph into pieces of at most `chunkSize` characters. */
function toPieces(paragraph: string, chunkSize: number): string[] {
  if (!paragraph) {
    return [];
  }
  if (paragraph.length <= chunkSize) {
    return [paragraph];
  }

  const sentences = paragraph.match(/[^.!?]+[.!?]+["')\]]*|\S+$/g) ?? [];
  if (sentences.length <= 1) {
    return hardSplit(paragraph, chunkSize);
  }

  const pieces: string[] = [];
  let current = '';

  for (const match of sentences) {
    const sentence = match.trim();
    if (!sentence) {
      continue;
    }

    if (!current) {
      current = sentence;
    } else if (`${current} ${sentence}`.length <= chunkSize) {
      current = `${current} ${sentence}`;
    } else {
      pieces.push(current);
      current = sentence;
    }

    if (current.length > chunkSize) {
      pieces.push(...hardSplit(current, chunkSize));
      current = '';
    }
  }

  if (current) {
    pieces.push(current);
  }
  return pieces;
}

/** Slices overlong text at word boundaries where possible. */
function hardSplit(text: string, chunkSize: number): string[] {
  const pieces: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end);
      if (space > start + Math.floor(chunkSize / 2)) {
        end = space;
      }
    }
    const piece = text.slice(start, end).trim();
    if (piece) {
      pieces.push(piece);
    }
    start = end;
  }

  return pieces;
}

/** Returns the last `length` characters of `text`, cut back to a word edge. */
function tailWithWordBoundary(text: string, length: number): string {
  if (length <= 0 || text.length <= length) {
    return '';
  }
  const tail = text.slice(text.length - length);
  const space = tail.indexOf(' ');
  return space > -1 && space < length - 1 ? tail.slice(space + 1) : tail;
}
