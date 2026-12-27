// The PrometheusRule and the dashboard of the Helm chart come from infra/observability (#1096): the chart holds copies, because
// it can only read its own files, and these tests keep them the same and check what is rendered from them.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse, parseAllDocuments } from 'yaml';

const source = new URL('../../infra/observability/', import.meta.url);
const chart = new URL('../../infra/helm/elysion/', import.meta.url);
const rules = parse(readFileSync(new URL('alerts.yml', source), 'utf8')).groups[0].rules;
const helm = spawnSync('helm', ['version']).status === 0;

function render(...set) {
  const args = [
    'template',
    'elysion',
    fileURLToPath(chart),
    '--namespace',
    'apps',
    '-f',
    fileURLToPath(new URL('values-kind.yaml', chart)),
    ...set.flatMap((value) => ['--set', value]),
  ];
  const documents = parseAllDocuments(execFileSync('helm', args, { encoding: 'utf8' }))
    .map((document) => document.toJS())
    .filter(Boolean);
  return (kind, name) =>
    documents.find((d) => d.kind === kind && (name === undefined || d.metadata.name === name));
}

const all = ['serviceMonitor', 'prometheusRule', 'grafanaDashboard'].map(
  (name) => `monitoring.${name}.enabled=true`,
);
const rendered = (find) => find('PrometheusRule').spec.groups[0].rules;

describe('the monitoring of the Helm chart', () => {
  for (const file of ['alerts.yml', 'dashboard.json']) {
    it(`has a copy of ${file} that is the same`, () => {
      assert.ok(
        readFileSync(new URL(file, source)).equals(
          readFileSync(new URL(`files/observability/${file}`, chart)),
        ),
        `copy infra/observability/${file} to infra/helm/elysion/files/observability/`,
      );
    });
  }

  it('renders no rules and no dashboard by default', { skip: !helm }, () => {
    const find = render('monitoring.serviceMonitor.enabled=true');
    assert.equal(find('PrometheusRule'), undefined);
    assert.equal(find('ConfigMap', 'elysion-dashboard'), undefined);
    assert.equal(find('ServiceMonitor').spec.jobLabel, undefined);
  });

  it('renders the rules that fit the cluster, with its job names', { skip: !helm }, () => {
    const find = render(...all);
    const expected = rules.filter(
      (rule) => !['BackupTooOld', 'CertificateExpiresSoon'].includes(rule.alert),
    );
    assert.equal(find('ServiceMonitor').spec.jobLabel, 'app.kubernetes.io/component');
    assert.deepEqual(
      rendered(find),
      expected.map((rule) =>
        rule.alert === 'ServiceDown'
          ? { ...rule, expr: 'up{namespace="apps",job=~"bff|realtime|business-backend"} == 0' }
          : rule,
      ),
    );
  });

  it('renders the Traefik and backup rules when asked to', { skip: !helm }, () => {
    const find = render(
      ...all,
      'monitoring.prometheusRule.traefikJob=traefik-metrics',
      'monitoring.prometheusRule.backup=true',
    );
    assert.deepEqual(
      rendered(find).map((rule) => rule.alert),
      rules.map((rule) => rule.alert),
    );
    assert.equal(
      rendered(find)[0].expr,
      'up{namespace="apps",job=~"bff|realtime|business-backend"} == 0 or up{job="traefik-metrics"} == 0',
    );
  });

  it('renders the dashboard with the label of the sidecar', { skip: !helm }, () => {
    const find = render(
      'monitoring.grafanaDashboard.enabled=true',
      'monitoring.grafanaDashboard.label=my_dashboards',
      'monitoring.grafanaDashboard.labelValue=yes',
    );
    const map = find('ConfigMap', 'elysion-dashboard');
    assert.equal(map.metadata.labels.my_dashboards, 'yes');
    assert.deepEqual(
      JSON.parse(map.data['elysion.json']),
      JSON.parse(readFileSync(new URL('dashboard.json', source), 'utf8')),
    );
  });
});
