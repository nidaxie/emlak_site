import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';
import { DeveloperProfileType, Role } from '../../generated/prisma/enums';
import { normalizeEmail } from './normalize';
import { PasswordService } from './password.service';

@Injectable()
export class LocalDemoAccountsService implements OnModuleInit {
  private readonly logger = new Logger(LocalDemoAccountsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async onModuleInit() {
    if (
      this.config.get<string>('NODE_ENV') !== 'development' ||
      this.config.get<string>('ENABLE_DEMO_ACCOUNTS') !== 'true'
    ) {
      return;
    }

    const password = this.config.get<string>('DEMO_ACCOUNTS_PASSWORD') ?? '';
    if (!password) {
      this.logger.error('Demo accounts skipped: DEMO_ACCOUNTS_PASSWORD is missing.');
      return;
    }

    const demos = [
      { email: 'demo.user@yuva.local', role: Role.USER },
      { email: 'demo.agent@yuva.local', role: Role.AGENT },
      { email: 'demo.admin@yuva.local', role: Role.ADMIN },
      { email: 'demo.contractor@yuva.local', role: Role.CONTRACTOR },
      { email: 'demo.company@yuva.local', role: Role.CONSTRUCTION_COMPANY },
    ];

    for (const demo of demos) {
      const email = normalizeEmail(demo.email);

      try {
        await this.prisma.$transaction(async (tx) => {
          const existing = await tx.user.findUnique({
            where: { email },
            select: { id: true, role: true },
          });

          if (existing) {
            this.logger.warn(
              `Demo account skipped: ${email} already exists with role ${existing.role}.`,
            );
            return;
          }

          const user = await tx.user.create({
            data: {
              email,
              passwordHash: await this.passwords.hash(password),
              role: demo.role,
              isActive: true,
            },
            select: { id: true },
          });

          if (demo.role === Role.AGENT) {
            await tx.agentProfile.create({
              data: {
                userId: user.id,
                slug: 'yuva-demo-agent',
                companyName: 'YUVA Demo Emlak',
                phone: '05000000000',
                email,
                taxNumber: '0000000000',
                city: 'Konya',
                district: 'Selçuklu',
                address: 'Yerel demo adresi',
                description: 'Yerel geliştirme ortamı demo profili.',
              },
            });
          }

          if (
            demo.role === Role.CONTRACTOR ||
            demo.role === Role.CONSTRUCTION_COMPANY
          ) {
            const isContractor = demo.role === Role.CONTRACTOR;
            const displayName = isContractor
              ? 'YUVA Demo Müteahhit'
              : 'YUVA Demo İnşaat Şirketi';

            await tx.developerProfile.create({
              data: {
                userId: user.id,
                profileType: isContractor
                  ? DeveloperProfileType.CONTRACTOR
                  : DeveloperProfileType.CONSTRUCTION_COMPANY,
                slug: isContractor
                  ? 'yuva-demo-contractor'
                  : 'yuva-demo-company',
                displayName,
                legalName: displayName,
                phone: '05000000000',
                email,
                taxNumber: '0000000000',
                contractorLicenseNumber: 'DEMO-000',
                city: 'Konya',
                district: 'Selçuklu',
                address: 'Yerel demo adresi',
                description: 'Yerel geliştirme ortamı demo profili.',
              },
            });
          }
        });

        this.logger.log(`Demo account checked: ${email}`);
      } catch (error) {
        this.logger.error(
          `Demo account could not be prepared: ${email}`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
  }
}
