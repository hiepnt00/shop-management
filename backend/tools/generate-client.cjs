const { spawnSync } = require("node:child_process");
const { copyFileSync, existsSync, mkdtempSync, rmdirSync, unlinkSync } = require("node:fs");
const path = require("node:path");

// Resolve the generator and its default output from the API's own node_modules.
// Migrations always use the canonical schema in database/prisma.
const backend = path.resolve(__dirname, "..");
const temporary = mkdtempSync(path.join(backend, ".prisma-generate-"));
const schema = path.join(temporary, "schema.prisma");
try {
  copyFileSync(path.join(backend, "../database/prisma/schema.prisma"), schema);
  const cli = path.join(backend, "node_modules/prisma/build/index.js");
  const result = spawnSync(process.execPath, [cli, "generate", "--schema", schema], {
    cwd: backend, stdio: "inherit", env: {...process.env, PRISMA_GENERATE_SKIP_AUTOINSTALL: "true"},
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (existsSync(schema)) unlinkSync(schema);
  rmdirSync(temporary);
}
