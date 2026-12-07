import { PropertyStatus } from '../../generated/prisma/enums';
import { agentListOrder, agentListWhere } from './agent-portfolio-query';
import { publicPropertyWhere } from './property-visibility';

describe('agent portfolio list query', () => {
  const profileId = '11111111-1111-1111-1111-111111111111';

  it('scopes every filter to the authenticated profile and ignores foreign ids', () => {
    const where = agentListWhere(profileId, {
      status: PropertyStatus.SOLD,
      search: ' villa ',
      publiclyVisible: 'true',
    });

    expect(where).toEqual({
      AND: [
        { agentProfileId: profileId, deletedAt: null },
        { status: PropertyStatus.SOLD },
        publicPropertyWhere,
        { title: { contains: 'villa', mode: 'insensitive' } },
      ],
    });
    expect(JSON.stringify(where)).not.toContain('ownerUserId');
  });

  it('orders oldest and price independently of the default', () => {
    expect(agentListOrder('oldest')).toEqual([
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(agentListOrder('price_desc')).toEqual([
      { price: 'desc' },
      { id: 'desc' },
    ]);
    expect(agentListOrder(undefined)).toEqual([
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);
  });
});
