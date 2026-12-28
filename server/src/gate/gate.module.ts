import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module.ts";
import { Gate } from "./gate.ts";

@Module({ imports: [AuthModule], providers: [Gate], exports: [Gate] })
export class GateModule {}
