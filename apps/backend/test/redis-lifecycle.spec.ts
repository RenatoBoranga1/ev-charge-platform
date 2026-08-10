import { RedisService } from '../src/redis/redis.service';

describe('RedisService lifecycle', () => {
  it('coalesces concurrent Nest initialization hooks into one connection', async () => {
    const service = new RedisService();
    let connected!: () => void;
    const connection = new Promise<void>((resolve) => (connected = resolve));
    const connect = jest.spyOn(service.client, 'connect').mockReturnValue(connection);
    Object.defineProperty(service.client, 'status', { configurable: true, value: 'wait' });

    const first = service.onModuleInit();
    const second = service.onModuleInit();
    expect(connect).toHaveBeenCalledTimes(1);
    connected();
    await Promise.all([first, second]);
    service.client.disconnect(false);
  });

  it('does not reconnect an already ready client', async () => {
    const service = new RedisService();
    const connect = jest.spyOn(service.client, 'connect');
    Object.defineProperty(service.client, 'status', { configurable: true, value: 'ready' });

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(connect).not.toHaveBeenCalled();
    service.client.disconnect(false);
  });

  it('waits for a connection already started by an infrastructure consumer', async () => {
    const service = new RedisService();
    const connect = jest.spyOn(service.client, 'connect');
    Object.defineProperty(service.client, 'status', { configurable: true, value: 'connecting' });

    const initialization = service.onModuleInit();
    service.client.emit('ready');
    await expect(initialization).resolves.toBeUndefined();
    expect(connect).not.toHaveBeenCalled();
    service.client.disconnect(false);
  });
});
