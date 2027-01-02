// The release job of ci.yml attaches the MCP server to the GitHub release (#1391, ADR 0042).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parse } from 'yaml';

const { jobs } = parse(readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8'));
const { steps } = jobs.release;

describe('the MCP server in the release job', () => {
  it('is made with the version of the release and attached to it as the last steps', () => {
    const [make, attach] = steps.slice(-2);

    assert.equal(make.run, 'pnpm --filter @elysion/mcp-server run package "$SEMVER"');
    assert.equal(
      attach.run,
      'gh release upload "v$SEMVER" "packages/mcp-server/release/elysion-mcp-$SEMVER.tgz" --clobber',
    );
    for (const step of [make, attach]) {
      assert.equal(step.env.SEMVER, '${{ needs.version.outputs.semver }}');
    }
  });

  // A failure has to show as a red job, after the images and the release exist.
  it('lets a failure fail the job, which runs after the images', () => {
    assert.ok([jobs.release.needs].flat().includes('images'));
    for (const step of steps) assert.equal(step['continue-on-error'], undefined);
  });
});
