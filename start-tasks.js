import http from 'http';
const options = {
  hostname: 'localhost',
  port: 3700,
  path: '/api/tasks/start',
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Auth-Token': 'admin123' }
};
const req = http.request(options, res => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Response:', data);
    process.exit(0);
  });
});
req.on('error', e => { console.error('Error:', e.message); process.exit(1); });
req.end();
