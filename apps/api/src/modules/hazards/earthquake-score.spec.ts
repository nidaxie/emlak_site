import {
  classifyScore,
  HAZARD_CLASSES,
  percentileFromSorted,
  percentileScore,
  relativeHazardScore,
  round2,
} from './earthquake-score';

describe('earthquake relative hazard score', () => {
  const sorted = [0.1, 0.2, 0.2, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];

  it('counts strictly smaller reference samples (ties are not below)', () => {
    expect(percentileFromSorted(sorted, 0.2)).toEqual({
      below: 1,
      equal: 3,
      total: 10,
    });
    expect(percentileScore(percentileFromSorted(sorted, 0.2))).toBe(10);
    expect(percentileScore(percentileFromSorted(sorted, 0.25))).toBe(40);
  });

  it('handles min, max and values outside the reference range', () => {
    expect(percentileScore(percentileFromSorted(sorted, 0.1))).toBe(0);
    expect(percentileScore(percentileFromSorted(sorted, 0.05))).toBe(0);
    expect(percentileScore(percentileFromSorted(sorted, 0.8))).toBe(90);
    expect(percentileScore(percentileFromSorted(sorted, 0.81))).toBe(100);
  });

  it('compares at 6-decimal precision like the database function', () => {
    const values = [0.123456, 0.123457];
    expect(percentileFromSorted(values, 0.1234564).below).toBe(0);
    expect(percentileFromSorted(values, 0.1234566).below).toBe(1);
  });

  it('is monotonic non-decreasing in PGA', () => {
    const reference = Array.from({ length: 997 }, (_, i) =>
      round2(Math.sin(i) ** 2),
    ).sort((a, b) => a - b);
    let previous = -1;
    for (let x = -0.1; x <= 1.1; x += 0.0007) {
      const score = percentileScore(percentileFromSorted(reference, x));
      expect(score).toBeGreaterThanOrEqual(previous);
      previous = score;
    }
  });

  it('classifies the five relative classes with half-open boundaries', () => {
    const cases: Array<[number, string]> = [
      [0, 'VERY_LOW'],
      [19.99, 'VERY_LOW'],
      [20, 'LOW'],
      [39.99, 'LOW'],
      [40, 'MODERATE'],
      [59.99, 'MODERATE'],
      [60, 'HIGH'],
      [79.99, 'HIGH'],
      [80, 'VERY_HIGH'],
      [100, 'VERY_HIGH'],
    ];
    for (const [score, code] of cases) {
      expect(classifyScore(score).code).toBe(code);
    }
    expect(HAZARD_CLASSES.map((c) => c.label)).toEqual([
      'Çok düşük',
      'Düşük',
      'Orta',
      'Yüksek',
      'Çok yüksek',
    ]);
  });

  it('derives the class from the rounded score', () => {
    // 1999/10000 = 19.99 -> VERY_LOW; 19995/100000 = 19.995 -> 20.00 -> LOW
    expect(percentileScore({ below: 1999, equal: 0, total: 10000 })).toBe(
      19.99,
    );
    const rounded = percentileScore({ below: 19995, equal: 0, total: 100000 });
    expect(rounded).toBe(20);
    expect(classifyScore(rounded).code).toBe('LOW');
  });

  it('produces no score when PGA or the reference is missing', () => {
    expect(relativeHazardScore(null, { below: 1, equal: 0, total: 2 })).toBe(
      null,
    );
    expect(relativeHazardScore(0.3, null)).toBe(null);
    expect(
      relativeHazardScore(Number.NaN, { below: 1, equal: 0, total: 2 }),
    ).toBe(null);
  });

  it('rejects invalid inputs', () => {
    expect(() => percentileScore({ below: 0, equal: 0, total: 0 })).toThrow();
    expect(() => percentileScore({ below: 5, equal: 0, total: 4 })).toThrow();
    expect(() => classifyScore(100.01)).toThrow();
    expect(() => classifyScore(-1)).toThrow();
  });

  it('does not depend on listings: the same reference gives the same score', () => {
    const rank = percentileFromSorted(sorted, 0.45);
    const before = percentileScore(rank);
    // A new listing is not part of the reference; nothing to add.
    const after = percentileScore(percentileFromSorted(sorted, 0.45));
    expect(after).toBe(before);
  });
});
