# Experiment Doctor starter stack

A one-command, self-hosted Flagsmith instance with Experimentation (beta)
enabled. It runs:

- **postgres** — the Flagsmith database (`flagsmith` schema, on a named volume)
- **flagsmith** — the API and dashboard UI on http://localhost:8000
- **flagsmith-task-processor** — the background worker that computes
  experiment results (required: results are produced by background tasks)

The image is pinned to `docker.flagsmith.com/flagsmith/flagsmith:2.295.2`.

## Start

```sh
docker compose -f starter/docker-compose.yml up -d
```

Then:

1. Open http://localhost:8000 and create an account.
2. Create an organisation when prompted.
3. Go to **Organisation Settings → API Keys** and create an admin API key.
4. Seed the demo experiment:

   ```sh
   FLAGSMITH_API_KEY=<your-organisation-api-key> npm run seed
   ```

   (Add `-- --broken` to also create a keyless variation for the broken-shop
   demo: `FLAGSMITH_API_KEY=<key> npm run seed -- --broken`.)

## Stop

```sh
docker compose -f starter/docker-compose.yml down
```

Add `-v` to also delete the database volume and wipe all data:

```sh
docker compose -f starter/docker-compose.yml down -v
```

## Secrets

`starter/.env.example` documents the three secrets. The compose file ships
dev-only defaults so `up -d` works with zero setup — copy `.env.example` to
`.env` and change them for anything real.

> Docker publishes host ports 8000 and 8001 on `127.0.0.1` only because the starter ships with development-only secrets.
