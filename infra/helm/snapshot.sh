#!/usr/bin/env bash
# The rendered chart as a test: `helm template` with each values file is compared with the committed copy in
# infra/helm/snapshots/, so a change to a template shows up in the pull request as a change to what the cluster gets.
#   infra/helm/snapshot.sh            fails when a rendering differs
#   infra/helm/snapshot.sh --update   writes the renderings (commit them)
# Both also check that values.schema.json refuses a value that is wrong on purpose: an unknown name and a wrong type.
set -euo pipefail
cd "$(dirname "$0")"

# Each case is a list of values files, the later ones on top.
render() {
  local file args=()
  for file in $1; do args+=(-f "$file"); done
  helm template elysion elysion "${args[@]}" --namespace elysion
}
declare -A cases=(
  [kind]=elysion/values-kind.yaml
  [production]=elysion/values-production.example.yaml
  [options]="elysion/values-kind.yaml snapshot-values/options.yaml"
)

status=0
for name in "${!cases[@]}"; do
  file="snapshots/$name.yaml"
  if [ "${1:-}" = "--update" ]; then
    mkdir -p snapshots
    render "${cases[$name]}" > "$file"
    echo "wrote $file"
  elif ! diff -u "$file" <(render "${cases[$name]}"); then
    echo "The chart rendered with ${cases[$name]} differs from $file: run infra/helm/snapshot.sh --update and commit it." >&2
    status=1
  fi
done

# Each of these has to fail, and because of the schema: a chart without it renders them with the defaults.
for wrong in replicas.bfff=2 replicas.bff=two; do
  if output=$(helm template elysion elysion -f elysion/values-kind.yaml --set "$wrong" 2>&1); then
    echo "The chart rendered with --set $wrong: elysion/values.schema.json has to refuse it." >&2
    status=1
  elif ! grep -q "don't meet the specifications of the schema" <<< "$output"; then
    printf 'The chart failed with --set %s, but not because of the schema:\n%s\n' "$wrong" "$output" >&2
    status=1
  fi
done
exit $status
