// Minimal OpenAI Responses API server for tests. `script(requestBody, n)` returns
// { text, calls: [{ name, args (object|string) }], inputTokens }; no model runs.
import { createServer } from 'node:http';

export async function startMock(script) {
  const requests = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.method !== 'POST' || !req.url.endsWith('/responses')) { res.writeHead(404).end('{}'); return; }
    const body = JSON.parse(raw || '{}');
    requests.push(body);
    const spec = await script(body, n++);
    const id = `resp_${n}`;
    const output = [];
    for (const [k, c] of (spec.calls || []).entries()) {
      output.push({ type: 'function_call', id: `fc_${n}_${k}`, call_id: `call_${n}_${k}`, name: c.name, arguments: typeof c.args === 'string' ? c.args : JSON.stringify(c.args), status: 'completed' });
    }
    if (spec.text !== undefined) output.push({ type: 'message', id: `msg_${n}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: spec.text, annotations: [] }] });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    send('response.created', { response: { id, status: 'in_progress' } });
    output.forEach((item, i) => { send('response.output_item.added', { output_index: i, item }); send('response.output_item.done', { output_index: i, item }); });
    const input = spec.inputTokens ?? 500;
    send('response.completed', { response: { id, status: 'completed', output, usage: { input_tokens: input, output_tokens: 40, total_tokens: input + 40, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } });
    res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, requests, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }) };
}
