import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Role } from '../../generated/prisma/enums';
import type { AuthUser } from '../../common/auth/auth-user';
import { isLocationConfirmed } from '../geocoding/location-state';
import { visibilityReasonsFor } from '../properties/property-visibility';
import { projectVisibilityReasons } from '../projects/project-visibility';

export type SubjectKind = 'property' | 'project';

// Konumsal analizin konusu (ilan veya konut projesi): görünürlük, sahiplik ve
// doğrulanmış konum tek yerden okunur. Kurallar ilan/proje modüllerinin
// merkezî görünürlük fonksiyonlarından gelir; burada yeniden yazılmaz.
export type LocationSubject = {
  kind: SubjectKind;
  id: string;
  ownerUserIds: string[];
  visibilityReasons: string[];
  publiclyVisible: boolean;
  locationConfirmed: boolean;
  /** Yalnız konum doğrulanmışsa dolu. */
  latitude: number | null;
  longitude: number | null;
  catalogNeighborhoodId: string | null;
  /** Konum + onaylanan adres izi; değişirse kayıtlı analiz geçersizdir. */
  locationFingerprint: string | null;
};

const ownerSelect = {
  isActive: true,
  user: { select: { id: true, isActive: true } },
} as const;

export function locationFingerprint(
  latitude: number,
  longitude: number,
  confirmedAddressFingerprint: string,
) {
  return createHash('sha256')
    .update(
      `${latitude.toFixed(6)},${longitude.toFixed(6)}|${confirmedAddressFingerprint}`,
    )
    .digest('hex')
    .slice(0, 32);
}

@Injectable()
export class LocationSubjectService {
  constructor(private readonly prisma: PrismaService) {}

  async load(kind: SubjectKind, id: string): Promise<LocationSubject | null> {
    if (kind === 'property') {
      const row = await this.prisma.property.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          moderationStatus: true,
          deletedAt: true,
          sellerType: true,
          latitude: true,
          longitude: true,
          locationStatus: true,
          addressFingerprint: true,
          confirmedAddressFingerprint: true,
          neighborhoodId: true,
          ownerUser: { select: { id: true, isActive: true } },
          agentProfile: { select: ownerSelect },
          developerProfile: { select: ownerSelect },
        },
      });
      if (!row) return null;
      const reasons = visibilityReasonsFor(row);
      const owners = [
        row.ownerUser?.id,
        row.agentProfile?.user?.id,
        row.developerProfile?.user?.id,
      ].filter((v): v is string => Boolean(v));
      return this.present('property', row, reasons, owners);
    }
    const row = await this.prisma.project.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        moderationStatus: true,
        deletedAt: true,
        latitude: true,
        longitude: true,
        locationStatus: true,
        addressFingerprint: true,
        confirmedAddressFingerprint: true,
        neighborhoodId: true,
        developerProfile: { select: ownerSelect },
      },
    });
    if (!row) return null;
    const reasons = projectVisibilityReasons(row);
    const owners = row.developerProfile?.user?.id
      ? [row.developerProfile.user.id]
      : [];
    return this.present('project', row, reasons, owners);
  }

  /**
   * Konuyu okur ve izleyicinin erişimini denetler. Kamuya açık olmayan bir
   * kayıt (taslak, pasif, silinmiş, moderasyonla engellenmiş, askıya alınmış
   * hesap/profil) yalnız sahibine ve ADMIN'e görünür; başkalarına "yok"
   * gibi davranılır (varlığı sızdırılmaz).
   */
  async loadForViewer(kind: SubjectKind, id: string, viewer?: AuthUser) {
    const subject = await this.load(kind, id);
    if (!subject || !canView(subject, viewer)) {
      throw new NotFoundException(
        kind === 'property' ? 'İlan bulunamadı.' : 'Proje bulunamadı.',
      );
    }
    return subject;
  }

  private present(
    kind: SubjectKind,
    row: {
      id: string;
      latitude: Parameters<typeof isLocationConfirmed>[0]['latitude'];
      longitude: Parameters<typeof isLocationConfirmed>[0]['longitude'];
      locationStatus: Parameters<
        typeof isLocationConfirmed
      >[0]['locationStatus'];
      addressFingerprint: string | null;
      confirmedAddressFingerprint: string | null;
      neighborhoodId: string | null;
    },
    reasons: string[],
    owners: string[],
  ): LocationSubject {
    const confirmed = isLocationConfirmed(row);
    const latitude = confirmed ? Number(row.latitude) : null;
    const longitude = confirmed ? Number(row.longitude) : null;
    return {
      kind,
      id: row.id,
      ownerUserIds: owners,
      visibilityReasons: reasons,
      publiclyVisible: reasons.length === 0,
      locationConfirmed: confirmed,
      latitude,
      longitude,
      catalogNeighborhoodId: row.neighborhoodId,
      locationFingerprint:
        confirmed && latitude !== null && longitude !== null
          ? locationFingerprint(
              latitude,
              longitude,
              row.confirmedAddressFingerprint as string,
            )
          : null,
    };
  }
}

export function isPrivilegedViewer(
  subject: LocationSubject,
  viewer?: AuthUser,
) {
  if (!viewer) return false;
  return viewer.role === Role.ADMIN || subject.ownerUserIds.includes(viewer.id);
}

export function canView(subject: LocationSubject, viewer?: AuthUser) {
  return subject.publiclyVisible || isPrivilegedViewer(subject, viewer);
}
