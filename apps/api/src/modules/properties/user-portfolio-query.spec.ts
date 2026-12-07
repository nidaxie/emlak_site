import { PropertyStatus } from '../../generated/prisma/enums';
import { publicPropertyWhere } from './property-visibility';
import { userListOrder, userListWhere } from './user-portfolio-query';

describe('individual portfolio list query', () => {
  const userId = '22222222-2222-2222-2222-222222222222';

  it('scopes filters to the authenticated individual owner', () => {
    const where = userListWhere(userId, {
      status: PropertyStatus.DRAFT,
      search: ' bahce ',
      publiclyVisible: 'true',
    });

    expect(where).toEqual({
      AND: [
        {
          sellerType: 'INDIVIDUAL',
          ownerUserId: userId,
          deletedAt: null,
        },
        { status: PropertyStatus.DRAFT },
        publicPropertyWhere,
        { title: { contains: 'bahce', mode: 'insensitive' } },
      ],
    });
    expect(JSON.stringify(where)).not.toContain('agentProfileId');
  });

  it('uses the same sort contract as the agent portfolio', () => {
    expect(userListOrder('price_asc')).toEqual([
      { price: 'asc' },
      { id: 'asc' },
    ]);
  });
});
