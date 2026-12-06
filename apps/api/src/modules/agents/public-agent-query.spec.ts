import { ModerationStatus, PropertyStatus } from '../../generated/prisma/enums';
import { publicPropertyWhere } from '../properties/property-visibility';
import {
  cardSummary,
  escapeLike,
  publicAgentStatisticsWhere,
  showcaseDescriptionMax,
} from './public-agent-query';

describe('public agent query', () => {
  it('prefers the showcase line and otherwise cuts the detailed description', () => {
    expect(cardSummary('Kısa vitrin', 'Uzun açıklama')).toBe('Kısa vitrin');
    expect(cardSummary('  ', '  Detaylı firma metni  ')).toBe(
      'Detaylı firma metni',
    );
    expect(cardSummary(null, null)).toBeNull();
    expect(cardSummary('   ', '   ')).toBeNull();
    expect(cardSummary(null, 'a'.repeat(200))).toHaveLength(
      showcaseDescriptionMax,
    );
  });

  it('escapes like wildcards in the company name search', () => {
    expect(escapeLike('100%_\\')).toBe('100\\%\\_\\\\');
  });

  it('counts published listings with the public visibility contract', () => {
    const where = publicAgentStatisticsWhere('profile-1');

    expect(where.published).toMatchObject({
      ...publicPropertyWhere,
      agentProfileId: 'profile-1',
      status: PropertyStatus.ACTIVE,
      moderationStatus: ModerationStatus.ALLOWED,
      deletedAt: null,
    });
    expect(where.sold.status).toBe(PropertyStatus.SOLD);
    expect(where.sold.moderationStatus).toBe(ModerationStatus.ALLOWED);
    expect(where.rented.status).toBe(PropertyStatus.RENTED);
    expect(where.sold.deletedAt).toBeNull();
  });
});
