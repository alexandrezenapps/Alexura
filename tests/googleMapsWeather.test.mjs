import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Google Maps Platform attribution & modern API compliance on server and client', () => {
  const srv = readText('server.ts');
  const ui = readText('src/12_ui.js');
  const css = readText('app/style.css');
  const body = readText('app/body.html');
  const envExample = readText('.env.example');

  // Official AI Studio attribution ID override & zero leaked keys
  assert.match(srv, /GMP_SOLUTION_ID\s*=\s*['"]gmp_mcp_codeassist_v1_aistudio['"]/);
  assert.match(ui, /gmp_mcp_codeassist_v1_aistudio/);
  assert.doesNotMatch(srv + ui, /gmp_git_agentskills_v1/);
  assert.doesNotMatch(srv + ui + body + envExample, /AIza[0-9A-Za-z_-]{20,}/);
  assert.match(envExample, /VITE_GOOGLE_MAPS_API_KEY=/);

  // Server endpoints for Google Maps config & hyperlocal weather/climate
  assert.match(srv, /app\.get\(['"]\/api\/maps\/config['"]/);
  assert.match(srv, /https:\/\/weather\.googleapis\.com\/v1\/currentConditions:lookup/);
  assert.match(srv, /https:\/\/weather\.googleapis\.com\/v1\/forecast\/days:lookup/);
  assert.match(srv, /https:\/\/weather\.googleapis\.com\/v1\/forecast\/hours:lookup/);
  assert.match(srv, /https:\/\/weather\.googleapis\.com\/v1\/publicAlerts:lookup/);
  assert.match(srv, /https:\/\/maps\.googleapis\.com\/maps\/api\/timezone\/json/);
  assert.match(srv, /https:\/\/maps\.googleapis\.com\/maps\/api\/elevation\/json/);
  assert.match(srv, /https:\/\/geocode\.googleapis\.com\/v4\/geocode\/location/);
  assert.match(srv, /authorityUri/);

  // Modern Maps JS SDK usage (zero legacy Marker / Autocomplete / Geocoder / PinElement.element)
  assert.match(ui, /google\.maps\.importLibrary\(['"]maps['"]\)/);
  assert.match(ui, /google\.maps\.importLibrary\(['"]marker['"]\)/);
  assert.match(ui, /google\.maps\.importLibrary\(['"]places['"]\)/);
  assert.match(ui, /AdvancedMarkerElement/);
  assert.match(ui, /PinElement/);
  assert.match(ui, /glyphText:/);
  assert.match(ui, /PlaceAutocompleteElement/);
  assert.match(ui, /['"]gmp-select['"]/);
  assert.match(ui, /place\.fetchFields\(/);
  assert.match(ui, /mapId:\s*cfg\.mapId\s*\|\|\s*['"]DEMO_MAP_ID['"]/);
  assert.match(ui, /internalUsageAttributionIds:\s*\[cfg\.attributionId\s*\|\|\s*WX_GMP_ATTRIBUTION_ID\]/);
  assert.match(ui, /internal-usage-attribution-ids/);
  assert.doesNotMatch(ui, /new\s+(?:google\.maps\.)?Marker\s*\(/);
  assert.doesNotMatch(ui, /new\s+(?:google\.maps\.)?places\.Autocomplete\s*\(/);
  assert.doesNotMatch(ui, /new\s+(?:google\.maps\.)?Geocoder\s*\(/);
  assert.doesNotMatch(ui, /DirectionsService/);

  // Case A Quota defense
  assert.match(ui, /window\.gm_authFailure/);
  assert.match(ui, /OverQuotaMapError/);
  assert.match(ui, /QuotaExceededError/);
  assert.match(ui, /gmp-quota-exceeded/);
  assert.match(body, /id="gmpQuotaBanner"/);

  // Explicit non-zero height on map container (CF2)
  assert.match(css, /\.wx-map-canvas\s*\{[\s\S]*height:\s*248px;[\s\S]*min-height:\s*220px;/);

  // API key sanitizer rejects short/dummy values like 88888 and prioritizes valid AIza keys
  assert.match(srv, /function normalizeMapsKeyCandidate\(/);
  assert.match(srv, /function getMapsApiKey\(/);
  assert.match(ui, /function wxIsValidMapsApiKey\(/);
});

test('Built localized HTML editions contain interactive Google Maps & microclimate UI', () => {
  const indexHtml = readText('index.html');
  const frHtml = readText('fr/index.html');
  const enHtml = readText('en/index.html');

  for (const html of [indexHtml, frHtml, enHtml]) {
    assert.match(html, /id="wxMapCanvas"/);
    assert.match(html, /id="wxPlaceAutocompleteSlot"/);
    assert.match(html, /id="btnWxPin"/);
    assert.match(html, /id="btnWxMapToggle"/);
    assert.match(html, /id="wxAlertsBox"/);
    assert.match(html, /id="wxHourlyGrid"/);
    assert.match(html, /id="wxPressureVal"/);
    assert.match(html, /id="wxElevationBadge"/);
    assert.match(html, /id="wxLocalTimeBadge"/);
    assert.match(html, /internal-usage-attribution-ids/);
  }

  assert.match(frHtml, /id="btnWxPin"[^>]*>📌 Épingler</);
  assert.match(frHtml, /data-map-type="terrain">Relief</);
  assert.match(enHtml, /id="btnWxPin"[^>]*>📌 Pin</);
  assert.match(enHtml, /data-map-type="terrain">Terrain</);
});
