# Running the server

One Ubuntu server runs everything: Caddy takes what comes from the internet and gives it to one Node process. The database and signing in are at Supabase, and the website is at Vercel.

| File | |
| --- | --- |
| `setup.sh` | Makes a server ready. Run it again when it has changed |
| `deploy.sh` | Puts a version on the server. It is there as `dolphin-deploy` |
| `Caddyfile` | HTTPS, limits and the log of requests. The address of the server is in it |
| `backup.mjs` | Saves the database, each night and before a migration |
| `close-data-api.sql` | Run once on a new database at Supabase |

## Each deploy

```bash
sudo dolphin-deploy            # main, or a branch, a tag or a commit
```

It builds the version, saves the database when a migration waits, runs the migration, starts the server and waits until `/health` says that all is well. When it does not, the version before it comes back. While the server starts, requests wait in Caddy for up to 20 seconds, and calls go on by themselves.

The settings are in Parameter Store under `dolphin-server-env`, one `NAME=value` in a line. Each deploy reads them again. All of them are in [server/.env.example](../server/.env.example).

- **A migration has to fit the version that still runs.** It is there first, and the old version is what comes back when the new one is not well. So a column is only dropped or renamed one release after the code has stopped using it.
- **Going back:** `sudo dolphin-deploy <commit>`. A version that is older than the database runs with it as it is.
- A migration waits 5 seconds for a table that is in use, and is tried 3 times. The pooler of Supabase may leave that out, so deploy at a quiet time.

## Once, on a server from before December 2026

1. **Look at `DATABASE_URL`.** The server no longer starts without an encrypted line. It needs `?sslmode=verify-full&sslrootcert=/etc/dolphin/supabase-ca.crt` at its end. Then nothing else changes.
2. `sudo dolphin-deploy` puts the new version there, still in the old way.
3. `sudo bash /srv/dolphin/current/deploy/setup.sh`. It adds a user who only builds, the backups and `pg_dump`, and gives Caddy the file from here. The one that was written by hand stays next to it, under `/etc/caddy`.
4. `sudo dolphin-deploy` again. Only now do the new limits of the service hold.
5. In Supabase, Database, Settings: turn on "Enforce SSL on incoming connections". Turn the Data API off, because nothing uses it.

## A new server

1. Give the machine a role that may read `dolphin-server-env`, and let the internet reach ports 80 and 443 and nothing else.
2. Point the address in the `Caddyfile` to it.
3. As root: `git clone --depth 1 https://github.com/ashish200729/dolphin.git && bash dolphin/deploy/setup.sh && dolphin-deploy`
4. With a new database: run `close-data-api.sql` in the SQL editor of Supabase. The log of the server warns until then.

## Backups

Off until `BACKUP_BUCKET` is in the settings, with the name of a private S3 bucket. Then the database goes there each night at 2 in India, and before each migration. Without a bucket, only the one before a migration is made, and stays on the server. The last 3 are always in `/var/backups/dolphin`.

- The role of the server needs `s3:PutObject` for the bucket and nothing more, so that whoever gets into the server cannot delete backups. Give the bucket a lifecycle rule that deletes what is older than 14 days.
- They hold everything that users wrote, and in the file that ends with `-users` who can sign in. Files of users are not in them when they are in R2.
- Try it: `sudo systemctl start dolphin-backup && journalctl -u dolphin-backup -n 5`

To bring one back, into an empty database:

```bash
pg_restore --no-owner --dbname "$NEW_DATABASE" 2026-12-28T2030-nightly.dump
```

It says that the schema `public` is there already, and goes on. In a new project of Supabase, first bring back the users with `--data-only` from the other file, and then run `close-data-api.sql`.

## When something is wrong

```bash
curl https://api.usedolphin.app/health       # 200 when the server and its database are well
sudo journalctl -u dolphin -f                # what it says now
sudo journalctl -u dolphin -g Pulse -n 30    # how it was in the last half hour, one line a minute
sudo journalctl -u caddy -n 100              # who asked for what
systemctl --failed                           # a backup that did not work is here
```

- What the numbers mean is in [server/README.md](../server/README.md#start-and-health). When a user sends you the id of an error, look for it in the log.
- Have something outside ask `/health` every minute and send you a mail. The server cannot tell you that it is gone.
- To keep somebody out: `update user_profiles set blocked_at = now() where email = '…'`. It holds within a minute. Set it to null to let them in again.
- To have Dolphin rest for everybody: `insert into service_settings (id, value) values ('pause', 'What users read')`. Delete the row to go on.

## The website

Vercel builds it from `dolphin-app`. The headers are in `dolphin-app/vercel.json`.

`Content-Security-Policy-Report-Only` says which scripts, pictures and servers a page may use. For now browsers only write into their console what they would stop, because nobody has looked at every screen with it yet. To make it count: open each screen of the website with the console open, sign in with Google, send a photo, play a voice sample, make a call. When nothing is reported, put the address of your project in place of `https://*.supabase.co`, and take `-Report-Only` out of the name. From then on a build stops when a page has an inline script that the policy does not know. `scripts/check-inline-scripts.mjs` says what to add.
