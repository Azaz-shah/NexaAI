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

  it('returns the assistant reply for the prompt', async () => {
    reply.mockResolvedValue('Hello from the AI');

    await expect(controller.chat({ prompt: 'Hi' })).resolves.toEqual({
      reply: 'Hello from the AI',
    });
    expect(reply).toHaveBeenCalledWith('Hi');
  });
});
