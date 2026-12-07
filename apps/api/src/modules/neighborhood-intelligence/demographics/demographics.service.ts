import { Injectable } from '@nestjs/common';

export const DEMOGRAPHIC_CATEGORIES = [
  'AGE_DISTRIBUTION',
  'GENDER_DISTRIBUTION',
  'FOREIGN_POPULATION',
  'EDUCATION_DISTRIBUTION',
  'LITERACY_RATE',
  'AVERAGE_HOUSEHOLD_SIZE',
  'HOUSEHOLD_TYPE',
  'INTERNAL_MIGRATION',
] as const;

@Injectable()
export class DemographicsService {
  categories() {
    return {
      total: DEMOGRAPHIC_CATEGORIES.length,
      categories: DEMOGRAPHIC_CATEGORIES,
    };
  }
}
