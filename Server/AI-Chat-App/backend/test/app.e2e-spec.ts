import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

// The Drizzle options provider is where AppModule connects to Postgres and
// runs migrations. Overriding it keeps the e2e suite free of a database;
// these tests only exercise request validation and routing, which never
// need a real connection. The db mock answers `select().from().orderBy()`
// with an empty list for GET /documents.
const DRIZZLE_MODULE_OPTIONS = 'DrizzleModuleOptions';
const dbMock = {
  select: () => ({ from: () => ({ orderBy: async () => [] }) }),
};

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DRIZZLE_MODULE_OPTIONS)
      .useValue({ db: dbMock })
      .compile();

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

  it('/documents (GET) returns an empty list without a database', async () => {
    // Retrieval/listing only run against the mocked db; the endpoint itself
    // must still be routed and validated correctly.
    const response = await request(app.getHttpServer())
      .get('/documents')
      .expect(200);
    expect(Array.isArray(response.body)).toBe(true);
  });

  afterEach(async () => {
    await app.close();
  });
});
