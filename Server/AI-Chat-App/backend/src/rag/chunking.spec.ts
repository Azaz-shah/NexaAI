import { chunkText } from './chunking.js';

describe('chunkText', () => {
  it('returns no chunks for empty or whitespace-only text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  \t ')).toEqual([]);
  });

  it('keeps short text as a single chunk with index 0', () => {
    expect(chunkText('Hello world.')).toEqual([
      { index: 0, content: 'Hello world.' },
    ]);
  });

  it('numbers chunks from zero in document order', () => {
    const paragraph = 'Sentence one. '.repeat(40).trim(); // ~540 chars
    const chunks = chunkText(`${paragraph}\n\n${paragraph}`, {
      chunkSize: 400,
      overlap: 50,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.index)).toEqual(
      chunks.map((_, index) => index),
    );
  });

  it('splits long text so every chunk respects chunkSize', () => {
    const text = Array.from(
      { length: 60 },
      (_, i) => `Paragraph ${i} with some meaningful content in it.`,
    ).join('\n\n');

    const chunks = chunkText(text, { chunkSize: 200, overlap: 40 });

    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(200);
      expect(chunk.content.length).toBeGreaterThan(0);
    }
  });

  it('carries overlap from one chunk into the next', () => {
    const text = Array.from(
      { length: 30 },
      (_, i) => `Alpha beta gamma delta epsilon ${i}.`,
    ).join('\n\n');

    const chunks = chunkText(text, { chunkSize: 150, overlap: 40 });

    expect(chunks.length).toBeGreaterThan(1);
    const [first, second] = chunks;
    const leadingSegment = second.content.split('\n\n')[0];
    // The second chunk opens with text taken from the end of the first.
    expect(leadingSegment.length).toBeGreaterThan(0);
    expect(first.content).toContain(leadingSegment);
  });

  it('splits a single unbroken paragraph at word boundaries', () => {
    const text = 'word '.repeat(500).trim(); // one "sentence", no punctuation

    const chunks = chunkText(text, { chunkSize: 300, overlap: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(300);
    }
    // Nothing is lost: every word still appears somewhere.
    const joined = chunks.map((chunk) => chunk.content).join(' ');
    expect(joined.split(' ')).toEqual(text.split(' '));
  });

  it('normalizes CRLF newlines and collapses blank-line runs', () => {
    const chunks = chunkText('Line one.\r\n\r\n\r\n\r\nLine two.');

    expect(chunks).toEqual([{ index: 0, content: 'Line one.\n\nLine two.' }]);
  });

  it('rejects an overlap that is not smaller than chunkSize', () => {
    expect(() => chunkText('text', { chunkSize: 100, overlap: 100 })).toThrow(
      'overlap must be between 0 and chunkSize (exclusive)',
    );
    expect(() => chunkText('text', { chunkSize: 0 })).toThrow(
      'chunkSize must be greater than 0',
    );
  });
});
