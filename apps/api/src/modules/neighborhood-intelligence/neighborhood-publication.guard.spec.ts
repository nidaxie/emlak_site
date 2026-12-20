import { HttpException } from '@nestjs/common';
import {
  NeighborhoodPublicationGuard,
  neighborhoodPublicationAllowed,
} from './neighborhood-publication.guard';

describe('neighborhoodPublicationAllowed', () => {
  it('allows local development and test environments', () => {
    expect(neighborhoodPublicationAllowed({ NODE_ENV: 'development' })).toBe(
      true,
    );
    expect(neighborhoodPublicationAllowed({ NODE_ENV: 'test' })).toBe(true);
    expect(neighborhoodPublicationAllowed({})).toBe(true);
  });

  it('blocks production unless publication is explicitly approved', () => {
    expect(neighborhoodPublicationAllowed({ NODE_ENV: 'production' })).toBe(
      false,
    );
    expect(
      neighborhoodPublicationAllowed({
        NODE_ENV: 'production',
        NEIGHBORHOOD_DATA_PUBLICATION_APPROVED: 'yes',
      }),
    ).toBe(false);
    expect(
      neighborhoodPublicationAllowed({
        NODE_ENV: 'production',
        NEIGHBORHOOD_DATA_PUBLICATION_APPROVED: 'true',
      }),
    ).toBe(true);
  });

  it('answers 451 with a stable code in unlicensed production', () => {
    const previous = { ...process.env };
    process.env.NODE_ENV = 'production';
    delete process.env.NEIGHBORHOOD_DATA_PUBLICATION_APPROVED;
    try {
      const guard = new NeighborhoodPublicationGuard();
      let error: unknown;
      try {
        guard.canActivate();
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(451);
      expect((error as HttpException).getResponse()).toMatchObject({
        code: 'NEIGHBORHOOD_DATA_NOT_LICENSED',
      });
    } finally {
      process.env = previous;
    }
  });
});
