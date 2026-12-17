import { Test, TestingModule } from '@nestjs/testing';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

describe('ChatController', () => {
  let controller: ChatController;
  const reply = vi.fn();

  beforeEach(async () => {
    reply.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [{ provide: ChatService, useValue: { reply } }],
    }).compile();

    controller = module.get<ChatController>(ChatController);
  });

  it('returns the assistant reply and its sources for the prompt', async () => {
    const expected = {
      reply: 'Hello from the AI',
      sources: [
        {
          documentId: 'doc-1',
          filename: 'notes.txt',
          chunkIndex: 0,
          snippet: 'snippet',
          score: 0.9,
        },
      ],
    };
    reply.mockResolvedValue(expected);

    await expect(controller.chat({ prompt: 'Hi' })).resolves.toEqual(expected);
    expect(reply).toHaveBeenCalledWith('Hi');
  });
});
