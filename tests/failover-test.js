import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  insecureSkipTLSVerify: true,
  vus: 20,
  duration: '60s',
  thresholds: {
    http_req_failed: ['rate<0.02'],
  },
};

const BASE_URL = __ENV.TARGET_URL || 'https://10.0.10.136';

export function setup() {
  const headers = { 'Content-Type': 'application/json' };
  const creds = {
    username: 'k6tester',
    password: 'K6TestPass2026!',
    password_confirm: 'K6TestPass2026!',
    name: 'K6 Load Tester',
  };
  http.post(`${BASE_URL}/api/auth/register`, JSON.stringify(creds), { headers });
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ username: creds.username, password: creds.password }),
    { headers }
  );
  const body = loginRes.json();
  const token = body.access_token || body.token || (body.data && body.data.token);
  return { token };
}

export default function (data) {
  const res = http.get(`${BASE_URL}/api/groups`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  check(res, {
    'groups status is 200 during failover': (r) => r.status === 200,
  });
  sleep(0.2);
}
