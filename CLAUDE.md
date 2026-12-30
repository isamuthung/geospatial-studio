# Geospatial Intelligence

A single-user map workspace that runs on the user's own computer with Docker. The README
describes the features. `docs/architecture.md` explains the code.

## If the user asks you to run it

1. Check that Docker is running: `docker info`. If not, ask the user to install or open
   Docker Desktop.
2. From the repository root:

   ```
   docker compose up --build --detach --wait --wait-timeout 900
   ```

   The first run downloads and builds everything and takes several minutes. Run it in the
   background if your command limit is shorter. No `.env`, account or API key is needed, so
   do not ask for any.
3. On a fresh install, check it: `python scripts/smoke.py` (needs only Python 3). It expects
   exactly the bundled data and one demo project, so it fails once the user has added their
   own. That is not a broken install.
4. Tell the user to open <http://localhost:3400>, where the project **Los Angeles County
   Power and Pollution** is ready to look at.

## If it does not start

Start with `docker compose ps` and `docker compose logs --tail 200 api web db`.

| Problem | Fix |
| --- | --- |
| Port 3400 is in use | Set both `WEB_PORT=3410` and `WEB_URL=http://localhost:3410` in `.env`, then start again. Pass `--web http://127.0.0.1:3410` to the smoke check. Do not stop the other program. |
| "This install does not answer to …" | Open the address in `WEB_URL`, or change `WEB_URL` to the one in use. |
| `env_file` or `required` is rejected | Docker Compose is older than 2.24. Update Docker. |
| No space left | Tell the user. Do not clear Docker data yourself. |
| A `NEXT_PUBLIC_…` setting has no effect | It is written in during the build. Run `docker compose up --build` again. |

## Never delete the user's work

Projects and data are stored only in Docker volumes. Do not run any of these unless the user
asks to erase their work and knows it cannot be undone:

- `docker compose down -v`
- `docker volume rm` or `docker volume prune`
- `docker system prune --volumes`

`docker compose down` and `docker compose up --build` are safe. To try something risky, use a
separate copy with its own volumes and port:

```
WEB_PORT=3410 WEB_URL=http://localhost:3410 docker compose -p gi-test up --build --detach --wait
docker compose -p gi-test down -v
```

Keep `-p gi-test` on the second command. Without it, the user's own data is deleted.

## Hosting

Follow `docs/hosting.md`. The app has no accounts, so never put it on the internet
without `APP_PASSWORD` and HTTPS, and never publish the API, database or Redis ports. A
server costs money: agree on that with the user before creating anything.

## Changing the code

| Folder | Contents |
| --- | --- |
| `apps/web` | Next.js interface and its `/api` proxy routes |
| `apps/api` | FastAPI, imports, analysis, exports, database migrations |
| `site` | The GitHub Pages demo, one exported map |

Run what CI runs before you finish:

```
cd apps/web && npm ci && npm run lint -- --quiet && npx tsc --noEmit && npm test
cd apps/api && pip install -r requirements.txt "pytest>=8" "pytest-asyncio>=0.24" && pytest -q
```

- The containers hold a copy of the code. Rebuild to see a change in the app.
- Change a project's saved state only through `updateSnapshot` in `WorkspaceShell.tsx`. It
  handles undo and saving.
- Database changes need an Alembic migration in `apps/api/alembic`. It runs on the next start.
- Keep `apps/web/src/middleware.ts` guarding every request. It is the only access control.
- Never commit `.env`, keys or the user's own data.
