# GeoIP data

`dbip-country-lite.mmdb` is downloaded by `scripts/fetch-geoip.js` and used
only for country-level traffic reporting.

- Source: [DB-IP Lite IP-to-Country](https://db-ip.com/db/download/ip-to-country-lite)
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Attribution: IP geolocation by DB-IP (https://db-ip.com)

The file itself is not committed. Update it with:

```bash
npm run geoip:update
```

or set `DBIP_COUNTRY_URL` to a newer pinned monthly URL. Docker builds run the
fetch script during the image build; if the download fails the build continues
and country data is left empty rather than breaking analytics ingestion.
