import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { updateLabel, type UpdateState } from '../utils/desktopUpdate';

const base: UpdateState = { status: 'idle', currentVersion: '1.2.45', version: null, percent: 0, message: '' };

describe('updateLabel', () => {
  it('offers a check before anything is known', () => {
    assert.equal(updateLabel(null), 'Check for updates');
    assert.equal(updateLabel(base), 'Check for updates');
  });

  it('names the new version when one is found', () => {
    assert.equal(updateLabel({ ...base, status: 'available', version: '1.2.46' }), 'Update to version 1.2.46');
  });

  it('shows progress while downloading and a restart once it is ready', () => {
    assert.equal(updateLabel({ ...base, status: 'downloading', percent: 40 }), 'Downloading update… 40%');
    assert.equal(updateLabel({ ...base, status: 'ready', version: '1.2.46' }), 'Restart to finish the update');
  });

  it('says so when the app is already the newest', () => {
    assert.equal(updateLabel({ ...base, status: 'none' }), 'You have the latest version');
  });
});
