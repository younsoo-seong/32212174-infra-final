import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  insecureSkipTLSVerify: true,
  stages: [
    { duration: '15s', target: 20 },
    { duration: '45s', target: 50 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300'],
  },
};

const BASE_URL = __ENV.TARGET_URL || 'https://10.0.10.136';
const NO_CACHE = __ENV.NO_CACHE === '1' ? '?nocache=1' : '';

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
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  let groupId = 1;
  const groupsRes = http.get(`${BASE_URL}/api/groups`, { headers: authHeaders });
  const groupsBody = groupsRes.json();
  const list = Array.isArray(groupsBody) ? groupsBody : (groupsBody.groups || groupsBody.data || []);

  if (list.length > 0) {
    groupId = list[0].id;
  } else {
    const createRes = http.post(
      `${BASE_URL}/api/groups`,
      JSON.stringify({ name: 'K6 Benchmark Club', description: 'Load test group' }),
      { headers: authHeaders }
    );
    const created = createRes.json();
    groupId = created.id || (created.group && created.group.id) || (created.data && created.data.id) || 1;
  }

  return { token, groupId };
}

export default function (data) {
  const params = {
    headers: { Authorization: `Bearer ${data.token}` },
  };

  const resBal = http.get(`${BASE_URL}/api/groups/${data.groupId}/balance${NO_CACHE}`, params);
  check(resBal, {
    'balance status is 200': (r) => r.status === 200,
  });

  const resTx = http.get(`${BASE_URL}/api/groups/${data.groupId}/transactions${NO_CACHE}`, params);
  check(resTx, {
    'transactions status is 200': (r) => r.status === 200,
  });

  sleep(0.2);
}
