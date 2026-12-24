import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { refusalReason } from '../server/requestGuard';

const own = { host: '127.0.0.1:47322', origin: 'http://127.0.0.1:47322' };

describe('refusalReason', () => {
  it('lets the app itself and local tools in', () => {
    assert.equal(refusalReason({ method: 'POST', ...own }), null);
    assert.equal(refusalReason({ method: 'POST', host: 'localhost:3000' }), null);
    assert.equal(refusalReason({ method: 'GET', host: '[::1]:3000' }), null);
  });
  it('refuses a domain that was pointed at this computer', () => {
    assert.ok(refusalReason({ method: 'GET', host: 'evil.example:47322' }));
    assert.ok(refusalReason({ method: 'GET', host: '127.0.0.1.evil.example' }));
    assert.ok(refusalReason({ method: 'GET' }));
  });
  it('refuses changes sent by another website or another local port', () => {
    for (const origin of ['https://evil.example', 'null', 'http://127.0.0.1:9999']) {
      assert.ok(refusalReason({ method: 'POST', host: own.host, origin }), origin);
    }
  });
  it('honours HOST and APP_URL when the person set them', () => {
    assert.equal(refusalReason({ method: 'GET', host: '192.168.1.5:3000' }, { listenHost: '192.168.1.5' }), null);
    const appUrl = 'https://captions.example';
    assert.equal(refusalReason({ method: 'POST', host: 'captions.example', origin: appUrl }, { appUrl }), null);
    assert.ok(refusalReason({ method: 'POST', host: '192.168.1.5:3000', origin: 'https://evil.example' }, { listenHost: '0.0.0.0' }));
  });
});
