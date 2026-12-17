import { BadRequestException } from '@nestjs/common';
import { extractText, getDocumentProxy } from 'unpdf';

/** File extensions RAG can ingest, lower-case and including the dot. */
export const SUPPORTED_EXTENSIONS = ['.pdf', '.md', '.markdown', '.txt'];

/** Returns the lower-case extension of a filename, including the dot. */
export function getExtension(filename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return match ? `.${match[1].toLowerCase()}` : '';
}

/**
 * Extracts plain text from an uploaded file.
 *
 * PDFs are parsed with `unpdf` (pure-JS pdf.js, no native dependencies);
 * Markdown and plain text are decoded as UTF-8.
 */
export async function extractFileText(
  buffer: Buffer,
  filename: string,
): Promise<string> {
  const extension = getExtension(filename);

  if (extension === '.pdf') {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: true });
      return text;
    } catch {
      throw new BadRequestException(
        'Could not read the PDF. It may be corrupted or password-protected.',
      );
    }
  }

  if (
    extension === '.md' ||
    extension === '.markdown' ||
    extension === '.txt'
  ) {
    return buffer.toString('utf-8').replace(/^\uFEFF/, '');
  }

  throw new BadRequestException(
    `Unsupported file type "${extension || filename}". Upload one of: ${SUPPORTED_EXTENSIONS.join(', ')}.`,
  );
}
