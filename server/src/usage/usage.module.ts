import { Global, Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";

import { PrismaService } from "../prisma.service.ts";
import { LimitFilter } from "./limit.filter.ts";
import { UsageController } from "./usage.controller.ts";
import { UsageService } from "./usage.service.ts";
import { UsageStore } from "./usage.store.ts";

/** Everything that costs something asks here, so it does not have to be imported everywhere. */
@Global()
@Module({
  controllers: [UsageController],
  providers: [PrismaService, UsageService, UsageStore, { provide: APP_FILTER, useClass: LimitFilter }],
  exports: [UsageService],
})
export class UsageModule {}
