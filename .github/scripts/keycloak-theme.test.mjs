import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

const source = new URL('../../infra/keycloak/themes/elysion/login/', import.meta.url);
const copy = new URL('../../infra/helm/elysion/files/keycloak-theme/', import.meta.url);
const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(
      (entry) =>
        `${entry.parentPath.slice(dir.pathname.length)}${entry.parentPath.length > dir.pathname.length ? '/' : ''}${entry.name}`,
    )
    .sort();

describe('the Keycloak login theme', () => {
  it('is the realm’s login theme, in English and German', () => {
    const realm = JSON.parse(
      readFileSync(new URL('../../infra/keycloak/realm-elysion.json', import.meta.url), 'utf8'),
    );
    assert.equal(realm.loginTheme, 'elysion');
    assert.deepEqual(realm.supportedLocales, ['en', 'de']);
    assert.ok(files(source).includes('messages/messages_de.properties'));
  });

  it('has a copy in the Helm chart that is the same', () => {
    assert.deepEqual(files(copy), files(source));
    for (const file of files(source)) {
      assert.ok(
        readFileSync(new URL(file, source)).equals(readFileSync(new URL(file, copy))),
        `${file} differs: copy infra/keycloak/themes/elysion/login to infra/helm/elysion/files/keycloak-theme`,
      );
    }
  });

  it('is mounted by the compose file', () => {
    assert.match(
      readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8'),
      /infra\/keycloak\/themes\/elysion:\/opt\/keycloak\/themes\/elysion/,
    );
  });
});
