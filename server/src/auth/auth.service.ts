import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service.ts";
import type { AuthenticatedUser } from "./decorators/current-user.decorator.ts";

export interface UserProfileResponse {
  id: string;
  email: string | null;
  timezone: string;
  agreedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function sanitizeTimezone(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return trimmed;
  } catch {
    return undefined;
  }
}

@Injectable()
export class AuthService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getOrCreateProfile(
    user: AuthenticatedUser,
    timezone?: string,
  ): Promise<UserProfileResponse> {
    const safeTz = sanitizeTimezone(timezone);
    return this.prisma.db.orm.public.UserProfile.upsert({
      create: {
        id: user.id,
        email: user.email,
        timezone: safeTz ?? "Asia/Kolkata",
      },
      update: {
        ...(user.email !== null && { email: user.email }),
        ...(safeTz && { timezone: safeTz }),
      },
    });
  }

  async agree(user: AuthenticatedUser): Promise<Date | null> {
    const { UserProfile } = this.prisma.db.orm.public;
    // The app can be here before it has asked for the profile.
    await UserProfile.upsert({ create: { id: user.id, email: user.email }, update: {} });
    await UserProfile.where({ id: user.id })
      .where((profile) => profile.agreedAt.isNull())
      .updateAndCount({ agreedAt: new Date() });
    return (await UserProfile.first({ id: user.id }))?.agreedAt ?? null;
  }

  async updateTimezone(userId: string, timezone: string): Promise<{ timezone: string }> {
    const safeTz = sanitizeTimezone(timezone) ?? "Asia/Kolkata";
    await this.prisma.db.orm.public.UserProfile.where({ id: userId }).updateFirst({
      timezone: safeTz,
    });
    return { timezone: safeTz };
  }
}
