import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/chat (POST) rejects a missing prompt', () => {
    return request(app.getHttpServer()).post('/chat').send({}).expect(400);
  });

  it('/chat (POST) rejects an empty prompt', () => {
    return request(app.getHttpServer())
      .post('/chat')
      .send({ prompt: '   ' })
      .expect(400);
  });

  afterEach(async () => {
    await app.close();
  });
});
