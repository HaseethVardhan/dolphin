import { Module } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { AttachmentService } from "./attachment.service.ts";
import { AttachmentStore } from "./attachment.store.ts";
import { FileReader } from "./file-reader.ts";

@Module({
  providers: [PrismaService, AttachmentStore, AttachmentService, FileReader],
  exports: [AttachmentStore, AttachmentService],
})
export class FilesModule {}
