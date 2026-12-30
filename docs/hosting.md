# Put it on a server

You only need this to reach the app from other devices. On your own computer, follow the
[README](../README.md) instead.

This runs the same Docker setup on one Linux server, and adds HTTPS and a password. The
database and files stay on that server, so no other cloud service is needed.

**Before you start**

- It is still for one person. Everyone with the password sees and can change everything.
- The server costs whatever your provider charges, for as long as it exists.
- To publish a finished map, you don't need a server. Export it as a website and put it on
  GitHub Pages or any static host.
- GitHub Pages, Vercel and similar cannot run the app itself. It needs a database and
  a server that stays on.

## What you need

- A Linux server with at least 4 GB of memory and 30 GB of disk. Large layers need more.
- [Docker Engine](https://docs.docker.com/engine/install/) with Docker Compose 2.24 or
  later, and Git.
- A domain or subdomain with a DNS record pointing to the server.
- Ports 80 and 443 open to the internet. Open port 22 only to yourself if you can. Nothing
  else needs to be open.

## Set it up

On the server:

```
git clone https://github.com/isamuthung/geospatial-studio.git
cd geospatial-studio
openssl rand -hex 24
```

The last command prints a random password. Create a file named `.env` with your own domain
and that password:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.hosted.yml
APP_DOMAIN=maps.example.com
APP_PASSWORD=the-random-password
```

Then start it:

```
docker compose up --build --detach --wait --wait-timeout 900
```

Open `https://` and your domain. The browser asks for a user name and password. Any user
name works.

`COMPOSE_FILE` makes every `docker compose` command use the hosted settings. Without it, the
app starts without HTTPS and only answers on the server itself.

## Check it

```
python3 scripts/smoke.py --password the-random-password
```

It expects a fresh install, so it reports a failure once you add your own projects or data.

Also open the address in a private window and make sure it asks for the password.

## Back up

Everything is in two places: the database, and a folder of exported files.

```
docker compose exec db pg_dump -U spatial -Fc -f /tmp/backup.dump geospatial_intelligence
docker compose cp db:/tmp/backup.dump ./backup.dump
docker compose cp api:/data ./backup-files
```

Copy both off the server. Give each backup a new name, and keep more than one.

To restore, which **replaces everything in the app**:

```
docker compose stop web api
docker compose cp ./backup.dump db:/tmp/backup.dump
docker compose exec db dropdb -U spatial geospatial_intelligence
docker compose exec db createdb -U spatial geospatial_intelligence
docker compose exec db pg_restore -U spatial -d geospatial_intelligence /tmp/backup.dump
docker compose cp ./backup-files/. api:/data
docker compose exec redis redis-cli FLUSHALL
docker compose up --detach --wait
```

## Update

Back up first, then:

```
git pull
docker compose up --build --detach --wait --wait-timeout 900
```

## If something is wrong

| What you see | What to do |
| --- | --- |
| Certificate warning or no answer | Check that the DNS record points to the server and ports 80 and 443 are open. Then run `docker compose logs proxy`. |
| "This install does not answer to …" | `APP_DOMAIN` does not match the address you opened. |
| "Set APP_PASSWORD in .env" | The password is missing. The hosted setup does not start without one. |
| The build stops with "Killed" | The server ran out of memory. Use a larger one or add swap. |
| Anything else | `docker compose ps`, then `docker compose logs --tail 200 api web`. |

`docker compose down` stops the app and keeps your work. Adding `-v` deletes it.
