import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseFilePipeBuilder,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { DocumentsService, type DocumentSummary } from './documents.service.js';

/** Maximum accepted upload size, in bytes (10 MiB). */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  /** Parses, chunks, embeds and indexes an uploaded file. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    // No storage option: multer's default is in-memory, which is what the
    // ingestion pipeline expects (file.buffer).
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }),
  )
  upload(
    @UploadedFile(
      new ParseFilePipeBuilder()
        .addMaxSizeValidator({ maxSize: MAX_UPLOAD_BYTES })
        .build({ fileIsRequired: true }),
    )
    file: Express.Multer.File,
  ): Promise<DocumentSummary> {
    return this.documents.ingest(file);
  }

  /** Lists every indexed document. */
  @Get()
  list(): Promise<DocumentSummary[]> {
    return this.documents.list();
  }

  /** Deletes a document and all of its chunks. */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(@Param('id', { schema: z.uuid() }) id: string): Promise<void> {
    return this.documents.remove(id);
  }
}
