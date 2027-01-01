import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPolicies, loadPolicyConfig } from './policies.mjs';
import { classifyRequest } from './request-kind.mjs';
import { loadGuardConfig } from './guard-config.mjs';
import { createVramGuard } from './vram-guard.mjs';
import { writeCommandReply } from './chat-commands.mjs';
import { applyMessagesPolicies, messagesPath, requestKind, streamError } from './anthropic.mjs';
import { createBasalt } from './basalt.mjs';
import { loadSettings } from './settings.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const settings = loadSettings();
const basalt = settings.basalt ? createBasalt(settings) : null;
const control = settings.controlDir;
const python = path.join(control, 'python', 'python.exe');
const strataCli = path.join(control, 'strata.py');
const logPath = path.join(root, 'router.log');
const upstream = settings.upstream;

// How long to hold the active model before switching to a different queued model
const TOOL_CALL_GRACE_MS = 25_000; // Wait for tool execution + follow-up request
const TURN_END_GRACE_MS = 1_500;   // Short buffer after a normal final reply
const SSE_KEEPALIVE_MS = 10_000;   // Prevent client timeout while queued/loading

const TOOL_CALL_RE = /"type"\s*:\s*"(?:function_call|custom_tool_call|local_shell_call|mcp_call|tool_use)"|"tool_calls"\s*:\s*\[/;

const profiles = settings.models;
const profileNames = Object.values(profiles);
const policyConfig = loadPolicyConfig(settings.flags);
const env = {
  ...process.env,
  STRATA_HOME: control,
  STRATA_COMPONENTS_DIR: settings.componentsDir,
  PYTHONUTF8: '1',
  ...settings.strataEnv,
};

let activeProfile = null;
let activeRuntime = null;   // the saved profile actually started: activeProfile or its "<name>-sized" copy
let inFlight = 0;
let switching = false;
let lastResponseHadToolCall = false;
let graceTimer = null;
const queue = [];

const modelOf = profile => Object.keys(profiles).find(id => profiles[id] === profile) ?? null;
const guardConfig = loadGuardConfig(settings.flags);
if (basalt && guardConfig.sizeAtLoad) throw new Error('ROUTER_VRAM_SIZE_AT_LOAD needs a Strata profile');
const guard = guardConfig.enabled ? createVramGuard({
  cfg: guardConfig,
  upstream,
  profilesDir: settings.profilesDir,
  sizedDir: path.join(root, 'sized-profiles'),
  router: {
    isIdle: () => inFlight === 0 && !switching && queue.length === 0,
    lock: () => { switching = true; },
    unlock: () => { switching = false; processQueue(); },
    activeProfile: () => activeProfile,
    basalt,
    modelOf,
    restart: async profile => {
      await log(`restarting profile ${profile}`);
      await stopAll();
      await startProfile(profile);
      if (basalt) await basalt.control('load');
      lastResponseHadToolCall = false;
    },
    unload: () => stopAll(),
    strata: args => strata(args),
    log: message => log(message),
  },
}) : null;

async function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  await appendFile(logPath, line, 'utf8');
}

function strata(args, acceptsStaleStatus = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [strataCli, ...args], {
      cwd: control,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => {
      try {
        const result = JSON.parse(stdout);
        if (code === 0 || (acceptsStaleStatus && code === 6 && result.state === 'stale')) {
          resolve(result);
          return;
        }
      } catch (error) {
        if (code === 0) {
          reject(new Error(`strata returned invalid JSON: ${error.message}`));
          return;
        }
      }
      reject(Object.assign(new Error(`strata ${args.join(' ')} exited ${code}: ${(stderr || stdout).trim()}`), { exitCode: code }));
    });
  });
}

// Exit 3 ("helper stopped by itself, or does not answer") is what status gives for the runtime the previous router
// left behind while --die-with-pid is still shutting it down, up to about 8 s after a router restart. Wait it out.
const STATUS_RETRY_MS = 2_000;
const STATUS_ATTEMPTS = 6;

async function status(profile) {
  if (basalt) return { state: await basalt.health() ? 'ready' : 'stopped' };
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await strata(['runtime', 'status', '--profile', profile, '--json'], true);
    } catch (error) {
      if (error.exitCode !== 3 || attempt === STATUS_ATTEMPTS) throw error;
      await log(`status ${profile} exit 3 (attempt ${attempt}); retrying in ${STATUS_RETRY_MS} ms`);
      await new Promise(resolve => setTimeout(resolve, STATUS_RETRY_MS));
    }
  }
}

async function stop(profile) {
  const current = await status(profile);
  if (current.state !== 'stopped') {
    await strata(['runtime', 'stop', '--profile', profile, '--json']);
    await strata(['runtime', 'cleanup', '--profile', profile, '--json']);
  }
}

async function stopAll() {
  if (basalt) await basalt.control('unload');
  activeProfile = null;
  activeRuntime = null;
  if (basalt) return;
  for (const profile of guard ? guard.runtimeNames(profileNames) : profileNames) {
    await stop(profile);
  }
}

async function startProfile(profile) {
  const runtime = guard ? await guard.runtimeFor(profile) : profile;
  if (basalt) await basalt.start();
  else await startStrata(runtime);
  activeProfile = profile;
  activeRuntime = runtime;
  guard?.onStarted();
}

async function startStrata(runtime) {
  const started = await strata([
    'runtime', 'start', '--profile', runtime,
    '--die-with-pid', String(process.pid), '--wait', '120', '--json',
  ]);
  if (!started.ok || started.state !== 'ready') {
    throw new Error(`Strata profile ${runtime} did not become ready`);
  }
}

function clearGraceTimer() {
  if (graceTimer) {
    clearTimeout(graceTimer);
    graceTimer = null;
  }
}

function pruneAborted() {
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    if (queue[i].signal.aborted) {
      queue.splice(i, 1);
    }
  }
}

function makeRelease() {
  let released = false;
  return (hadToolCall = false) => {
    if (released) return;
    released = true;
    lastResponseHadToolCall = hadToolCall;
    inFlight -= 1;
    guard?.onIdle();
    void processQueue();
  };
}

async function ensureProfileAndRun(item) {
  switching = true;
  try {
    const currentStatus = activeProfile ? await status(activeRuntime) : null;
    if (currentStatus?.state !== 'ready') activeProfile = null;

    if (activeProfile !== item.desired) {
      await log(`switching profile ${activeProfile ?? 'none'} -> ${item.desired} for ${item.model}`);
      if (!basalt) await stopAll();
      if (item.signal.aborted) {
        throw new Error('Client disconnected while switching model');
      }
      await startProfile(item.desired);
      lastResponseHadToolCall = false;
      await log(`active profile ${item.desired} for model ${item.model}; model will lazy-load on request`);
    }

    if (item.signal.aborted) {
      throw new Error('Client disconnected while queued');
    }

    inFlight += 1;
    switching = false;
    item.cleanup();
    item.resolve(makeRelease());
  } catch (error) {
    switching = false;
    item.cleanup();
    item.reject(error);
    void processQueue();
  }
}

function processQueue(bypassGrace = false) {
  if (switching || inFlight > 0) return;
  pruneAborted();

  if (queue.length === 0) {
    clearGraceTimer();
    return;
  }

  // Prefer follow-up requests for the already-loaded model so turns don't ping-pong
  if (activeProfile) {
    const sameIdx = queue.findIndex(entry => entry.desired === activeProfile);
    if (sameIdx !== -1) {
      clearGraceTimer();
      const [item] = queue.splice(sameIdx, 1);
      void ensureProfileAndRun(item);
      return;
    }

    if (!bypassGrace) {
      if (!graceTimer) {
        const delay = lastResponseHadToolCall ? TOOL_CALL_GRACE_MS : TURN_END_GRACE_MS;
        void log(`holding ${activeProfile} for ${delay}ms before switching to ${queue[0].desired} (tool_call=${lastResponseHadToolCall})`);
        graceTimer = setTimeout(() => {
          graceTimer = null;
          processQueue(true);
        }, delay);
      }
      return;
    }
  }

  clearGraceTimer();
  const item = queue.shift();
  void ensureProfileAndRun(item);
}

function acquireModel(model, signal) {
  const desired = Object.hasOwn(profiles, model) && profiles[model];
  if (!desired) return Promise.reject(new Error(`Model is not enabled: ${model}`));
  if (signal.aborted) return Promise.reject(new Error('Client disconnected'));

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const idx = queue.indexOf(entry);
      if (idx !== -1) {
        queue.splice(idx, 1);
        void log(`dropped cancelled queued request for ${model}`);
        if (queue.length === 0) clearGraceTimer();
        reject(new Error('Client disconnected while queued'));
      }
    };

    const entry = {
      desired,
      model,
      signal,
      resolve,
      reject,
      cleanup: () => signal.removeEventListener('abort', onAbort),
    };

    signal.addEventListener('abort', onAbort, { once: true });
    queue.push(entry);
    if (inFlight > 0 || switching || (activeProfile && activeProfile !== desired)) {
      void log(`queued request for ${model} (active=${activeProfile ?? 'none'}, in_flight=${inFlight}, queue=${queue.length})`);
    }
    processQueue();
  });
}

function json(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) throw new Error('Request body exceeds 16 MiB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const messages = messagesPath(url.pathname);   // Claude Code: 'messages' | 'count_tokens' | null
  if (request.method === 'GET' && ['/health', '/v1/health'].includes(url.pathname)) {
    json(response, 200, {
      ok: true,
      active_profile: activeProfile,
      in_flight: inFlight,
      switching,
      queue_length: queue.length,
    });
    return;
  }
  if (request.method === 'GET' && ['/models', '/v1/models'].includes(url.pathname)) {
    json(response, 200, {
      object: 'list',
      data: Object.keys(profiles).map(id => ({ id, object: 'model', created: 0, owned_by: basalt ? 'basalt' : 'strata' })),
    });
    return;
  }
  if (request.method !== 'POST' || !(messages || ['/v1/chat/completions', '/v1/responses'].includes(url.pathname))) {
    json(response, 404, { error: { message: 'Unsupported Strata router endpoint' } });
    return;
  }

  let body;
  try {
    body = await readBody(request);
  } catch (error) {
    json(response, 413, { error: { message: error.message } });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    json(response, 400, { error: { message: 'Request body must be valid JSON' } });
    return;
  }

  // Opt-in policies (see policies.mjs); all off unless their ROUTER_POLICY_* flag is set. A failure leaves the request as sent.
  let forwardBody = body;
  if (messages || (policyConfig.enabled && url.pathname === '/v1/responses')) {
    try {
      const activeModel = modelOf(activeProfile);
      const result = messages
        ? applyMessagesPolicies(payload, policyConfig, { activeModel, sessionId: request.headers['x-claude-code-session-id'] })
        : applyPolicies(payload, request.headers, policyConfig, { activeModel });
      for (const action of result.actions) {
        await log(`policy ${action} (kind=${result.kind}, thread=${String(result.threadId ?? '-').slice(0, 8)})`);
      }
      if (result.actions.length) {
        payload = result.payload;
        forwardBody = Buffer.from(JSON.stringify(payload));
      }
    } catch (error) {
      await log(`policy error, request forwarded unchanged: ${error.message}`);
    }
  }

  const abort = new AbortController();
  const markAborted = () => {
    if (!response.writableEnded) abort.abort();
  };
  request.once('aborted', markAborted);
  response.once('close', markAborted);

  // If a streaming request waits in queue or during cold-load, send SSE comments to prevent timeouts
  let sseStarted = false;
  let keepAliveTimer = null;
  if (payload.stream === true) {
    keepAliveTimer = setInterval(() => {
      if (abort.signal.aborted || response.writableEnded) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
        return;
      }
      if (!response.headersSent) {
        response.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        sseStarted = true;
      }
      response.write(': queued\n\n');
    }, SSE_KEEPALIVE_MS);
  }

  const stopKeepAlive = () => {
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
  };

  const api = messages ? 'messages' : url.pathname === '/v1/responses' ? 'responses' : 'chat';
  const errorEvent = (message, type, extra) => (messages ? streamError(message)
    : `event: error\ndata: ${JSON.stringify({ error: { message, ...(type && { type }), ...extra } })}\n\n`);
  const errorBody = (message, type) => ({ ...(messages && { type: 'error' }), error: { message, type: messages ? 'api_error' : type } });
  const command = messages !== 'count_tokens' && guard?.command(api, payload, request.headers);
  if (command) {
    await log(`chat command ${command}`);
    const text = await guard.runCommand(command);
    stopKeepAlive();
    if (!response.writableEnded) writeCommandReply(response, api, payload.stream === true, text, payload.model);
    await log(`chat command ${command} answered: ${text.split('\n')[0]}`);
    return;
  }

  let release;
  try {
    release = await acquireModel(payload.model, abort.signal);
  } catch (error) {
    stopKeepAlive();
    await log(`switch failed for ${payload.model}: ${error.message}`);
    if (!response.writableEnded) {
      if (sseStarted) {
        response.write(errorEvent(error.message, 'server_error'));
        response.end();
      } else if (!response.headersSent) {
        json(response, 503, errorBody(error.message, 'server_error'));
      }
    }
    return;
  }
  guard?.onBusy();
  const servedBy = activeProfile;

  // A token count can arrive while a tool runs; it must not shorten the hold on the model.
  let hadToolCall = messages === 'count_tokens' && lastResponseHadToolCall;
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (value && !['host', 'content-length', 'connection', 'transfer-encoding', 'expect'].includes(key)) {
        headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
    }
    const upstreamResponse = await fetch(`${upstream}${url.pathname}${url.search}`, {
      method: 'POST',
      headers,
      body: forwardBody,
      signal: abort.signal,
    });

    stopKeepAlive();

    if (sseStarted && !upstreamResponse.ok) {
      const errText = await upstreamResponse.text().catch(() => `HTTP ${upstreamResponse.status}`);
      response.write(errorEvent(errText, null, { status: upstreamResponse.status }));
      response.end();
      await log(`request ${payload.model} ${url.pathname} -> HTTP ${upstreamResponse.status} (after SSE start)`);
      return;
    }

    if (!sseStarted) {
      const responseHeaders = Object.fromEntries(upstreamResponse.headers);
      for (const header of ['connection', 'content-encoding', 'content-length', 'transfer-encoding']) {
        delete responseHeaders[header];
      }
      response.writeHead(upstreamResponse.status, responseHeaders);
    }

    if (upstreamResponse.body) {
      let tail = '';
      const observer = upstreamResponse.ok && messages !== 'count_tokens' ? guard?.observer(api, payload.stream === true) : null;
      const inspector = new Transform({
        transform(chunk, _encoding, callback) {
          observer?.push(chunk);
          if (!hadToolCall) {
            const text = tail + Buffer.from(chunk).toString('utf8');
            if (TOOL_CALL_RE.test(text)) hadToolCall = true;
            tail = text.slice(-64);
          }
          callback(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(upstreamResponse.body), inspector, response);
      if (observer) {
        const stats = observer.finish();
        const kind = messages ? requestKind(payload) : api === 'responses' ? classifyRequest(request.headers, payload).kind : 'turn';
        await log(`response stats ${servedBy}: decode ${stats.decodeTokS ?? '?'} tok/s, output ${stats.outputTokens ?? '?'}, input ${stats.inputTokens ?? '?'}, cached ${stats.cachedTokens ?? '?'}`);
        await guard.afterResponse({ profile: servedBy, api, path: url.pathname, headers: Object.fromEntries(headers), payload, kind, stats });
      }
    } else {
      response.end();
    }
    await log(`request ${payload.model} ${url.pathname} -> HTTP ${upstreamResponse.status} (tool_call=${hadToolCall})`);
  } catch (error) {
    stopKeepAlive();
    if (!response.writableEnded) {
      if (sseStarted) {
        response.write(errorEvent(error.message, 'upstream_error'));
        response.end();
      } else if (!response.headersSent) {
        json(response, 502, errorBody(error.message, 'upstream_error'));
      }
    }
    await log(`upstream failed for ${payload.model}: ${error.message}; ${error.cause?.message ?? 'no cause'}`);
  } finally {
    stopKeepAlive();
    release(hadToolCall);
  }
});

server.listen(settings.port, '127.0.0.1', async () => {
  await log(`listening on http://127.0.0.1:${settings.port}; ${basalt ? 'Basalt' : 'Strata'} upstream ${upstream}; policies ${policyConfig.enabled ? JSON.stringify(policyConfig) : 'off'}; vram guard ${guard ? guard.describe() : 'off'}`);
});