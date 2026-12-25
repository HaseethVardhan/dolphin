import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service.ts";
import type { AuthenticatedUser } from "./decorators/current-user.decorator.ts";

export interface UserProfileResponse {
  id: string;
  email: string | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreateProfile(
    user: AuthenticatedUser,
  ): Promise<UserProfileResponse> {
    return this.prisma.db.orm.public.UserProfile.upsert({
      create: {
        id: user.id,
        email: user.email,
      },
      update: user.email !== null ? { email: user.email } : {},
    });
  }
}
