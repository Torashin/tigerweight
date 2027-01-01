// Reads settings.json (or the file named by ROUTER_SETTINGS). settings.example.json shows every field.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Windows-style %NAME% in a path.
const expand = (text, env) => text.replace(/%([^%]+)%/g, (whole, name) => env[name] ?? whole);

export function parseSettings(raw, env = process.env) {
  const { port = 8094, enginePort = 8093, models, strata = {}, flags = {} } = raw;
  if (!models || !Object.keys(models).length) throw new Error('settings: "models" must map at least one model id to a profile name');
  return {
    port,
    upstream: `http://127.0.0.1:${enginePort}`,
    models,
    basalt: raw.basalt,
    controlDir: expand(strata.controlDir ?? '%LOCALAPPDATA%\\Programs\\Strata\\control', env),
    componentsDir: expand(strata.componentsDir ?? '%LOCALAPPDATA%\\Strata\\components', env),
    profilesDir: expand(strata.profilesDir ?? '%APPDATA%\\Strata\\profiles', env),
    strataEnv: strata.env ?? {},
    // A real environment variable wins over the file, so one flag can be tried without editing it.
    flags: { ...flags, ...Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('ROUTER_'))) },
  };
}

export function loadSettings(env = process.env) {
  const file = env.ROUTER_SETTINGS ?? path.join(here, 'settings.json');
  if (!existsSync(file)) throw new Error(`No settings file at ${file}. Copy settings.example.json to settings.json and edit it.`);
  return parseSettings(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), env);
}
