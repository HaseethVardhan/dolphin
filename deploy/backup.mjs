// Saves the database, without the files of users that are in the bucket. It needs the settings of the server in its
// environment, and `pg_dump`. See deploy/README.md for how to bring one back.
//   node backup.mjs nightly             does nothing while BACKUP_BUCKET is empty
//   node backup.mjs before-migration    saves it here, and in the bucket when there is one
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const FOLDER = process.env.BACKUP_FOLDER ?? "/var/backups/dolphin";
const KEPT_HERE = 3;
const why = process.argv[2] ?? "nightly";
const bucket = (process.env.BACKUP_BUCKET ?? "").trim();

if (why === "nightly" && !bucket) {
  console.log("BACKUP_BUCKET is empty, so nothing was saved.");
  process.exit(0);
}

/**
 * `pg_dump` does not know all that may stand in the address of the server. It gets the parts in its environment, because
 * everybody on this computer can read a command.
 */
function partsOf(address) {
  const { hostname, port, username, password, pathname, searchParams } = new URL(address);
  // It needs one connection from beginning to end, which this pooler of Supabase only gives at its other port.
  const isPooler = hostname.endsWith(".pooler.supabase.com") && port === "6543";
  const parts = {
    PGHOST: hostname,
    PGPORT: isPooler ? "5432" : port || "5432",
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: decodeURIComponent(pathname.slice(1)),
    PGSSLMODE: searchParams.get("sslmode"),
    PGSSLROOTCERT: searchParams.get("sslrootcert"),
  };
  return Object.fromEntries(Object.entries(parts).filter(([, value]) => value));
}

const env = { ...process.env, ...partsOf(process.env.DATABASE_URL) };
const run = (command, ...args) => execFileSync(command, args, { env, stdio: ["ignore", "ignore", "inherit"] });

function save(name, ...what) {
  const file = join(FOLDER, name);
  try {
    run("pg_dump", "--format=custom", "--no-owner", "--no-privileges", `--file=${file}`, ...what);
    // A file that cannot be read is no backup.
    run("pg_restore", "--list", file);
  } catch (error) {
    rmSync(file, { force: true });
    throw error;
  }
  if (bucket) run("aws", "s3", "cp", "--only-show-errors", file, `s3://${bucket}/${name}`);
  console.log(`Saved ${bucket ? `s3://${bucket}/${name}` : file}`);
}

process.umask(0o077);
mkdirSync(FOLDER, { recursive: true });
const now = new Date().toISOString().slice(0, 16).replace(":", "");
save(`${now}-${why}.dump`, "--schema=public", "--schema=prisma");
try {
  // Everything belongs to an id from here. Without them nobody could sign in to what is theirs after a move.
  save(`${now}-${why}-users.dump`, "--data-only", "--table=auth.users", "--table=auth.identities");
} catch {
  console.error("Who can sign in was not saved. Supabase has that too.");
}

const timeOf = (name) => name.slice(0, now.length);
const files = readdirSync(FOLDER);
const kept = [...new Set(files.map(timeOf))].sort().slice(-KEPT_HERE);
for (const name of files) if (!kept.includes(timeOf(name))) rmSync(join(FOLDER, name));
