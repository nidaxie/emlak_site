import { HttpException } from '@nestjs/common';
import {
  EarthquakePublicationGuard,
  earthquakePublicationAllowed,
} from './earthquake-publication.guard';

describe('earthquakePublicationAllowed', () => {
  it('allows local development and test environments', () => {
    expect(earthquakePublicationAllowed({ NODE_ENV: 'development' })).toBe(
      true,
    );
    expect(earthquakePublicationAllowed({ NODE_ENV: 'test' })).toBe(true);
    expect(earthquakePublicationAllowed({})).toBe(true);
  });

  it('blocks production unless publication is explicitly approved', () => {
    expect(earthquakePublicationAllowed({ NODE_ENV: 'production' })).toBe(
      false,
    );
    expect(
      earthquakePublicationAllowed({
        NODE_ENV: 'production',
        EARTHQUAKE_DATA_PUBLICATION_APPROVED: 'yes',
      }),
    ).toBe(false);
    expect(
      earthquakePublicationAllowed({
        NODE_ENV: 'production',
        EARTHQUAKE_DATA_PUBLICATION_APPROVED: 'true',
      }),
    ).toBe(true);
  });

  it('answers 451 with a stable code in unlicensed production', () => {
    const previous = { ...process.env };
    process.env.NODE_ENV = 'production';
    delete process.env.EARTHQUAKE_DATA_PUBLICATION_APPROVED;
    try {
      const guard = new EarthquakePublicationGuard();
      let error: unknown;
      try {
        guard.canActivate();
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(451);
      expect((error as HttpException).getResponse()).toMatchObject({
        code: 'EARTHQUAKE_DATA_NOT_LICENSED',
      });
    } finally {
      process.env = previous;
    }
  });
});
