import { environment } from '../src/config/environment';
import { VersionController } from '../src/health/version.controller';

describe('VersionController', () => {
  it('exposes only public build metadata', () => {
    const result = new VersionController().version();

    expect(result).toEqual({
      buildCommit: environment.buildCommit,
      buildTime: environment.buildTime,
      service: 'solis-backend',
      version: environment.appVersion,
    });
    expect(JSON.stringify(result)).not.toContain(environment.jwtAccessSecret);
  });
});
