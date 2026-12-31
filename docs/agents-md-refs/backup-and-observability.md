# Backup, alerts and dashboard

- **Backup** (profile `backup`, `infra/backup/`, `scripts/restore.sh`; "Back up and restore" in [self-hosting.md](../self-hosting.md)): `scripts/backup-rehearsal.sh` is the check (the container workflow runs it). Change the scripts only together with a run of the rehearsal on a stack you can lose data in.
- **Alerts and dashboard** (`infra/observability/`, `docker-compose.observability.yml`, `pnpm dev:observability`, [docs/operations.md](../operations.md)): a new alert needs a `runbook` annotation, a section in `docs/operations.md` and a case in `alerts.test.yml`. The Helm chart renders both from copies in `infra/helm/elysion/files/observability/`: check that a new rule fits a cluster (`templates/prometheusrule.yaml`).
