import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/practice.html', ['practice.html', 'text/html; charset=utf-8']],
  ['/practice.js', ['practice.js', 'text/javascript; charset=utf-8']]
]);
const server = createServer(async (request, response) => {
  const file = files.get(request.url);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  const [name, type] = file;
  response.writeHead(200, { 'Content-Type': type });
  response.end(await readFile(new URL(name, import.meta.url)));
});
server.listen(4173, '127.0.0.1', () => console.log('Practice page: http://127.0.0.1:4173/practice.html'));
