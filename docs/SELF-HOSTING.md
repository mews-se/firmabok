# Självhosta Firmabok

Allt körs på din egen server, på ditt eget nätverk. README:ns
tvåkommandosinstallation är den normala vägen; det här dokumentet är
referensen bakom den.

## Arkitektur

En Compose-fil, [docker-compose.yml](../docker-compose.yml), rymmer
hela stacken:

```mermaid
flowchart LR
    user((Webbläsare))
    user -- "http://SERVER-IP" --> nginx

    subgraph stack["docker-compose.yml"]
        nginx["proxy<br/>nginx · :80"]
        app["app<br/>Next.js · :3000"]
        cron["cron<br/>supercronic"]
        migrate["migrate<br/>engångs"]
        db[("db<br/>postgres")]
        auth["auth · GoTrue"]
        rest["rest · PostgREST"]
        vol[("storage_data<br/>dokumentvolym")]

        nginx --> app
        nginx -- /auth/v1 --> auth
        nginx -- /rest/v1 --> rest
        app --- vol
        cron -. Bearer CRON_SECRET .-> app
        migrate --> db
        auth & rest --> db
    end
```

Designval som är bra att känna till:

- **En adress, ren HTTP.** nginx skickar Supabase-prefixen till rätt
  tjänst och allt annat till appen. Ingen CORS, inga certifikat, inga
  varningar: stacken är byggd för ett privat LAN och appens cookies
  följer adressens schema (`lib/auth/cookie-secure.ts`).
- **Ingen Kong, ingen studio, ingen pooler, ingen realtime, ingen
  storage-api.** Tjänsterna sköter JWT-verifieringen själva;
  administrera databasen med `psql` genom `docker exec`. Appen frågar
  servern i bakgrunden efter ändringar gjorda utanför den egna fliken
  i stället för att hålla websockets öppna, och dokumentarkivet läses
  och skrivs direkt av appen på volymen `storage_data`. De två
  tyngsta vilotjänsterna i stacken behövdes inte.
- **Migrationerna är en tjänst.** Engångscontainern `migrate` kör nya
  filer ur `supabase/migrations/` vid varje `up`, bokför dem i
  tabellen `_firmabok.migrations`, och appen får inte starta förrän
  den är klar. En uppdatering kan aldrig springa förbi schemat.
- **Namngivna volymer.** Databasen (`db_data`) och dokumentarkivet
  (`storage_data`) ligger under Dockers förvaltning; inget i
  utcheckningen ägs av root.

## Miljövariabler

`install-debian.sh` genererar `.env` vid första installationen och lägger
till nycklar som saknas när den körs igen.
Variablerna:

| Variabel | Betydelse |
|---|---|
| `DOMAIN` | Serverns LAN-IP, den du gav till `install-debian.sh` |
| `POSTGRES_PASSWORD` | Databaslösenord för alla tjänsteroller |
| `JWT_SECRET` | HS256-hemlighet som varje tjänst verifierar tokens mot |
| `ANON_KEY` / `SERVICE_ROLE_KEY` | JWT:er i Supabase-stil, signerade med `JWT_SECRET` |
| `CRON_SECRET` | Bearer-token som cron-sidovagnen autentiserar med |
| `PERSONNUMMER_ENCRYPTION_KEY` | Nyckeln som personnummer krypteras med i databasen (privatkunder, ROT/RUT); byts aldrig ut |
| `AUTH_SIGNUPS_DISABLED` | `true` efter första kontot (`install-debian.sh lock`) |
| `IMAGE_TAG` | Valfri: appens image-tagg, standard `latest` |

## Uppdatera

Kör installationskommandona från README:n igen (eller `git pull` i
utcheckningen och `./install-debian.sh <ip>` på nytt): scriptet hämtar
den nyare app-imagen, kör bara de migrationer som är nya och startar
om. Inget annat behöver skötas.

## Backup

De namngivna volymerna är inte kopierbara, så ta backuper logiskt:

```bash
docker exec firmabok-db-1 pg_dump -U postgres --clean --if-exists --create -d postgres | gzip > firmabok-$(date +%F).sql.gz
```

`--create` behövs för att databasens egna inställningar (`search_path`)
ska komma med. Utan den går dumpen inte att återställa enligt stegen
nedan.

Överför den filen till någon lokal lagringsplats, gärna schemalagt. Som ett portabelt,
leverantörsneutralt lager ovanpå: exportera varje räkenskapsår som SIE
via appen (Rapporter → SIE), som vilket svenskt bokföringsprogram
som helst kan läsa in igen. Dokumenten ligger i volymen
`storage_data`; ta med den om du vill ha kopior på filnivå:

```bash
docker run --rm -v firmabok_storage_data:/data -v "$PWD":/out alpine tar czf /out/firmabok-documents.tgz -C /data .
```

Spara också `.env` på samma ställe. Utan `PERSONNUMMER_ENCRYPTION_KEY`
går de krypterade personnumren i en återställd databas inte att läsa.

### Återställa

Klona repot på den nya servern och lägg tillbaka den sparade `.env` i
utcheckningen. Har servern fått en ny adress ändrar du `DOMAIN`, resten
ska vara orört. Återställer du på en server där stacken redan körs,
stoppa den först med `docker compose down`; databasen som ligger där
ersätts av den i dumpen.

Starta bara databasen och läs in dumpen. Inget annat får vara anslutet,
eftersom databasen tas bort och skapas på nytt:

```bash
docker compose up -d --wait db
gunzip -c firmabok-2026-12-22.sql.gz | docker compose exec -T db psql -q -U postgres -d template1 -v ON_ERROR_STOP=1
```

Starta sedan resten och packa upp dokumenten:

```bash
docker compose up -d
docker compose exec -T app tar -xzf - -C /var/lib/firmabok-storage < firmabok-documents.tgz
```

Logga in och öppna ett verifikat med underlag för att se att både
databasen och dokumenten kom med.

## Bygga från källa

Den publicerade imagen är `ghcr.io/mews-se/firmabok`. För att köra ett
eget bygge i stället: gör först en vanlig installation (den genererar
`.env` med alla hemligheter), bygg sedan och peka om taggen:

```bash
docker build -t ghcr.io/mews-se/firmabok:local .
echo 'IMAGE_TAG=local' >> .env
./install-debian.sh <ip>
```

Versionen (ur `package.json`) visas längst ned i användarmenyn.

## Felsökning

**Hälsokollen blir aldrig grön.** Titta i loggarna (från utcheckningen):
`docker compose logs migrate app`. De vanliga orsakerna är ett
migrationsfel (migrate slutar med fel och appen startar aldrig) eller
felaktiga värden i `.env`.

**Port 80 är upptagen.** Något annat på servern äger den; stoppa det
eller ändra proxyns portmappning i Compose-filen. Skriptets hälsokoll
antar port 80, så efter en portändring är `docker compose up -d` från
utcheckningen den enklare vägen, med den nya porten i `DOMAIN`.

**Inloggningen studsar tillbaka till inloggningssidan.** Appens adress
och adressen i webbläsaren måste stämma överens: `DOMAIN` styr båda.
Kontrollera att du surfar till exakt `http://<DOMAIN>`.

**Registreringen är stängd och jag behöver ett konto till.** Sätt
`AUTH_SIGNUPS_DISABLED=false` i `.env`, kör `docker compose up -d`,
skapa kontot och kör sedan `./install-debian.sh lock` igen.

**Glömt lösenord.** Stacken skickar ingen e-post, så appen har inget
återställningsflöde. Sätt ett nytt lösenord via GoTrues admin-API i
stället. Från utcheckningen (där `.env` ligger):

```sh
. ./.env
curl -s "http://$DOMAIN/auth/v1/admin/users" \
  -H "apikey: $SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY"
```

Svaret listar kontona med `id` och e-postadress. Sätt sedan det nya
lösenordet (minst 6 tecken) för rätt `id`:

```sh
curl -s -X PUT "http://$DOMAIN/auth/v1/admin/users/<id>" \
  -H "apikey: $SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"password": "nytt-losenord"}'
```

**Docker säger att minnesgränserna kastas.** Meddelandet "Your kernel
does not support memory limit capabilities or the cgroup is not mounted"
kommer en gång per tjänst med `mem_limit`. Kärnan saknar då
memory-cgroupen: gränserna i Compose-filen faller bort och `docker stats`
visar 0 B för alla containrar. Stacken fungerar ändå. På en Raspberry Pi
sätter firmware `cgroup_disable=memory` vid start, så lägg till
`cgroup_enable=memory` sist på den enda raden i
`/boot/firmware/cmdline.txt` och starta om. Containrarna behåller sin
gamla inställning över omstarten, så kör
`docker compose up -d --force-recreate` efteråt för att gränserna ska
börja gälla.
