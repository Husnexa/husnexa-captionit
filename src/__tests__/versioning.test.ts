import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bumpPatch, compareVersions, nextBuildVersion, parseVersion } from '../utils/versioning';

describe('build versions', () => {
  it('reads and compares versions', () => {
    assert.deepEqual(parseVersion('v1.2.3-beta'), [1, 2, 3]);
    assert.equal(parseVersion('abc'), null);
    assert.ok(compareVersions('1.2.10', '1.2.9') > 0);
    assert.ok(compareVersions('1.3.0', '1.2.99') > 0);
    assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
    assert.equal(bumpPatch('1.2.3'), '1.2.4');
  });

  it('keeps a new version', () => {
    assert.equal(nextBuildVersion('1.3.0', { builtHere: false, installed: '1.2.3' }), '1.3.0');
    assert.equal(nextBuildVersion('1.2.3', { builtHere: false, installed: null }), '1.2.3');
  });

  it('goes up when built here already', () => {
    assert.equal(nextBuildVersion('1.2.3', { builtHere: true, installed: null }), '1.2.4');
  });

  it('goes above the installed copy built from elsewhere', () => {
    assert.equal(nextBuildVersion('1.2.3', { builtHere: false, installed: '1.2.3' }), '1.2.4');
    assert.equal(nextBuildVersion('1.2.3', { builtHere: false, installed: '1.2.7' }), '1.2.8');
    assert.equal(nextBuildVersion('1.2.3', { builtHere: true, installed: '1.2.1' }), '1.2.4');
  });
});
