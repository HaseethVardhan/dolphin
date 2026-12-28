import { isBuiltin } from "node:module";
import { defineConfig, type UserConfig } from "tsdown";

const optionalNestDependencies = [
  /^@nestjs\/microservices(?:\/|$)/,
  /^@nestjs\/platform-socket\.io(?:\/|$)/,
  /^@nestjs\/websockets(?:\/|$)/,
  /^class-transformer(?:\/|$)/,
  /^class-validator(?:\/|$)/,
];

const shared: UserConfig = {
  platform: "node",
  target: "node22.18",
  format: "esm",
  hash: false,
  outputOptions: {
    codeSplitting: false,
  },
  deps: {
    onlyBundle: false,
    alwaysBundle: (id) =>
      !isBuiltin(id) &&
      !optionalNestDependencies.some((pattern) => pattern.test(id)),
    neverBundle: optionalNestDependencies,
  },
};

/** Two programs: the server, and what opens a file for it in a process of its own. */
export default defineConfig(({ watch }) => [
  {
    ...shared,
    entry: { server: "src/main.ts" },
    clean: true,
    ...(watch && { onSuccess: "node dist/server.mjs" }),
  },
  { ...shared, entry: { extract: "src/files/extract.main.ts" }, clean: false },
]);
