import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ChatModule } from './chat/chat.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), ChatModule],
  controllers: [AppController],
  providers: [
    AppService,
    // Global so `@Body({ schema })` / `@Param('id', { schema })` are validated.
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
  ],
})
export class AppModule {}
