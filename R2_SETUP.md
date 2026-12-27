# Files in Cloudflare R2

Photos and files that users send are kept in a private bucket at [Cloudflare R2](https://developers.cloudflare.com/r2/). Without one they stay in Postgres, and one can only have 2 MB, so you do not need this on your computer.

The first 10 GB, 1 million uploads and 10 million downloads a month are free, and traffic out of R2 always is.

## 1. Make the bucket

1. Open **R2 object storage** in the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/r2/overview). The first time, it asks for a payment method.
2. **Create bucket**. Name it `dolphin-files`, choose the location hint **Asia-Pacific**, and the storage class **Standard**. The location cannot be changed later.
3. Leave public access, the `r2.dev` address and custom domains off. Only the server reads the bucket, so it needs no CORS rules either.

Use another bucket, such as `dolphin-files-dev`, for anything but production.

## 2. Make the keys

1. On the same page: **API Tokens**, **Manage**, **Create Account API token**.
2. Permission **Object Read & Write**, and only for this bucket.
3. Copy the **Access Key ID**, the **Secret Access Key** and the endpoint. The secret is shown only once.

## 3. Set them

In `server/.env` on your computer, or in `dolphin-server-env` in Parameter Store for the server:

```bash
R2_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
R2_BUCKET=dolphin-files
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
```

Then, in `server`:

```bash
npm run migrate
npm run check:r2
```

It should say `The bucket takes, gives back and deletes files.`

Start the server. Files that are still in Postgres move to the bucket by themselves, and the log says `Moved 12 files from Postgres to the bucket`. To see how far it is:

```sql
select place, count(*) from attachments where deleted_at is null group by place;
```

## Good to know

- On a server that is already running, deploy this version first and set the keys after that. Once files are in the bucket, do not go back to a version from before it: that one cannot open them, and leaves them in the bucket when they are deleted.
- To use another bucket, copy all files there before you change `R2_BUCKET`. The server would take files that are not there for deleted ones.
- Once files are in the bucket, the server needs the keys to open them. To change keys, make new ones, set them, restart, and only then delete the old ones.
- A backup of Postgres no longer has the files in it.
- Postgres reuses the room of the files that moved, but does not give it back to the disk by itself. `vacuum full attachments` does, and locks the table meanwhile.
