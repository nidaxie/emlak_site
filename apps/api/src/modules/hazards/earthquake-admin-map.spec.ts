import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  AdminServicePointsDto,
  SERVICE_LAYERS,
} from '../neighborhood-intelligence/dto/admin-service-points.dto';
import { SERVICE_TYPES } from '../neighborhood-intelligence/analysis/service-access-scoring';
import { AdminMapEventsDto } from './dto/admin-earthquake-map.dto';
import { faultTolerance } from './earthquake-admin-map.service';

const box = { minLat: '35', maxLat: '43', minLng: '25', maxLng: '46' };
const errors = (cls: new () => object, value: object) =>
  validateSync(plainToInstance(cls, value)).map((e) => e.property);

describe('yönetim haritası sorguları', () => {
  it('görünür alanı ve sınırları doğrular', () => {
    expect(errors(AdminMapEventsDto, box)).toEqual([]);
    expect(errors(AdminMapEventsDto, { ...box, maxLat: '30' })).toEqual([
      'maxLat',
    ]);
    expect(errors(AdminMapEventsDto, { ...box, maxLng: 'x' })).toContain(
      'maxLng',
    );
    expect(errors(AdminMapEventsDto, { ...box, limit: '2001' })).toEqual([
      'limit',
    ]);
    expect(errors(AdminMapEventsDto, { ...box, years: '7' })).toEqual([
      'years',
    ]);
  });

  it('yalnız tanımlı hizmet katmanlarını kabul eder', () => {
    expect(
      errors(AdminServicePointsDto, { ...box, layers: 'fuel,worship' }),
    ).toEqual([]);
    expect(errors(AdminServicePointsDto, { ...box, layers: 'ev' })).toEqual([
      'layers',
    ]);
  });

  it('katmanlar endeksin 16 türünü kapsar (sık seferli durak hariç)', () => {
    const inLayers = Object.values(SERVICE_LAYERS).flat() as string[];
    const scored = SERVICE_TYPES.map((s) => s.type).filter(
      (k) => k !== 'frequent_transit_stop',
    );
    expect([...inLayers].sort()).toEqual([...scored].sort());
  });

  it('sadeleştirme payı yakınlaştıkça küçülür', () => {
    expect(faultTolerance(5)).toBeGreaterThan(faultTolerance(9));
    expect(faultTolerance(19)).toBe(0.00005);
  });
});
