/* VoltFleet OS — integration settings. Nothing secret belongs in this file: it is served to every browser.

   Cloud sync: the publishable key is safe to ship in the browser. The database only allows reads of the demo
   world, and writes go through two checked functions (world_tick, world_push). Remove `url` to run fully offline. */
window.VOLTFLEET_CLOUD = {
  url: 'https://kwxadepnkyxgspvvqbzo.supabase.co',
  key: 'sb_publishable_XrkE8_IRZ1ejAOvdynd6bQ_nTAdog7c',
  region: 'London (eu-west-2)',
};

/* Maps: street maps drawn with Leaflet (js/vendor). Choose a tile provider:
     'carto'    CARTO Positron / Dark Matter. No key. Free for low traffic and non-commercial use; a commercial
                launch needs a CARTO licence or another provider.
     'osm'      OpenStreetMap's own tiles. No key. Light use only (tile.openstreetmap.org usage policy).
     'maptiler' MapTiler streets. Needs `key`: create one at maptiler.com and restrict it to your domain.
     'mapbox'   Mapbox light/dark. Needs `key` (a public pk. token restricted to your domain).
     'custom'   Your own tiles: set `url` (with {z}/{x}/{y}) and `attribution`.
     'none'     The built-in schematic map, no network needed.
   Routes: 'osrm' snaps journey lines to real roads through an OSRM server. The default is the public demo
   server, which is for testing only; run your own OSRM (or set routing: 'none') for production. */
/* Vehicle telematics through Smartcar (API v3). Only the public Connect client ID belongs here. The API client ID and
   secret are Supabase Edge Function secrets (SMARTCAR_CLIENT_ID, SMARTCAR_CLIENT_SECRET) used by
   supabase/functions/smartcar. mode: 'simulated' (Smartcar's simulated cars), 'test' or 'live'.
   Register this site's address (e.g. https://josh-1630.github.io/voltfleet-os/) as a redirect URI in Smartcar. */
window.VOLTFLEET_SMARTCAR = {
  clientId: '',
  mode: 'simulated',
};

/* CAPTCHA on sign-up, sign-in links, password resets and phone codes (QA round 4, R1-08). Off while siteKey is empty.
   To turn it on:
     1. Supabase -> Authentication -> Attack Protection: enable CAPTCHA, choose Cloudflare Turnstile or hCaptcha, and
        paste the provider's SECRET key there (never here).
     2. Put the provider's public site key below, and provider: 'turnstile' or 'hcaptcha'.
     3. Allow the provider in index.html's Content-Security-Policy, for example for Turnstile:
          script-src 'self' https://challenges.cloudflare.com;  frame-src https://challenges.cloudflare.com
        (for hCaptcha: https://hcaptcha.com https://*.hcaptcha.com in script-src, frame-src, style-src and connect-src).
   Do 2 and 3 before 1: once Supabase requires CAPTCHA, every sign-up and sign-in from an app without it is refused. */
window.VOLTFLEET_CAPTCHA = {
  provider: 'turnstile',
  siteKey: '',
};

/* Launch maps: MapTiler. The key is NOT kept in this repository. The deploy job (.github/workflows/pages.yml) writes it
   into the published copy of this file from the GitHub Actions secret MAPTILER_KEY. A MapTiler key is a browser key
   that every visitor's browser sees, so restrict it in MapTiler to this site's address (Allowed HTTP origins).
   Without a key (local runs, tests, or before the secret is added) the maps use `fallback`. */
window.VOLTFLEET_MAPS = {
  provider: 'maptiler',
  key: '', // filled in at deploy time; leave empty here
  fallback: 'carto',
  routing: 'osrm',
  osrmUrl: 'https://router.project-osrm.org',
};
