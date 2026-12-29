# ADR 0038: MiniStack as the AWS emulator for the dev stack and CI

- Status: Accepted (2026-12-29, by the product owner, as proposed)
- Date: 2026-12-27
- Issues: #908
- Builds on: [ADR 0007](0007-rustfs-replaces-minio.md) (RustFS, which stays), [ADR 0018](0018-kubernetes-packaging.md) (the Helm chart), [ADR 0023](0023-own-valkey-one-compose-file.md) (one compose file)

## Context

Elysion may run on AWS later. There is no Epic, no AWS account and no infrastructure code yet. The question is whether the dev
stack and CI should emulate AWS before that, and with what.

Today the stack uses the S3 API of RustFS (ADR 0007), a Postgres 18 container, a Valkey 9.1 container, settings from `.env` and
.NET user secrets, Traefik and a Helm chart that is tried on kind. Of these only the S3 API is a call into an AWS SDK
(`S3FileStore`).

## Sources

Each statement about a product carries one of these marks. Only **[spike]** was run; everything else was read, on 2026-12-27.

| Mark    | Source                                                                                                                                             |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [spike] | The run recorded under [Spike](#spike): MiniStack 1.6.3                                                                                            |
| [R]     | [README of MiniStack 1.6.3](https://github.com/ministackorg/ministack/blob/v1.6.3/README.md), released 2026-12-18                                  |
| [Sec]   | [SECURITY.md of MiniStack 1.6.3](https://github.com/ministackorg/ministack/blob/v1.6.3/SECURITY.md), 2026-12-18                                    |
| [src]   | [Source of MiniStack 1.6.3](https://github.com/ministackorg/ministack/tree/v1.6.3/ministack), 2026-12-18 (the file is named)                       |
| [GH]    | GitHub API for [ministackorg/ministack](https://github.com/ministackorg/ministack), read 2026-12-27                                                |
| [LS-L]  | [LocalStack licensing](https://docs.localstack.cloud/aws/licensing/), state "as of March 23rd, 2026"                                               |
| [LS-B]  | [LocalStack: the road ahead](https://blog.localstack.cloud/the-road-ahead-for-localstack/), published 2025-12-18, updated 2026-03-17               |
| [LS-G]  | [localstack/localstack](https://github.com/localstack/localstack), archived 2026-03-23                                                             |
| [LS-P]  | [LocalStack pricing](https://www.localstack.cloud/pricing), undated, read 2026-12-27                                                               |
| [Dk]    | [Docker Engine security](https://docs.docker.com/engine/security/#docker-daemon-attack-surface), undated, read 2026-12-27 (no version of the page) |

## Options

| Option                                              | What it gives                                                                                                    | What it costs                                                                                                                                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. MiniStack                                        | All target services in one free, MIT-licensed container, with real Postgres, Valkey, task and k3s containers [R] | A nine-month-old project [GH]; the Docker socket for four services [R] [Sec]; gaps listed below                                                                                                    |
| B. LocalStack                                       | The older product, with a company that sells support and plans [LS-P]                                            | An auth token; the free plan is for non-commercial use only; RDS, ElastiCache, ELBv2 and ECS need a paid plan (39 USD per licence and month, billed yearly), EKS a higher one [LS-L] [LS-B] [LS-P] |
| C. Stay on RustFS until there is a real AWS account | Nothing to build or maintain; the S3 path is already tested                                                      | No check of infrastructure code until the account exists. There is no such code today                                                                                                              |

About option B: the open-source repository is archived and its community edition gets no regular updates [LS-G] [LS-B]. The free
"Hobby" plan includes S3, Secrets Manager, KMS and CloudFormation and allows tests in CI, but not saved state [LS-L].

## Decision (proposed)

**C now, and A as the emulator when the AWS work starts.**

- The dev stack and CI emulate no AWS service today. RustFS stays; this ADR does not supersede ADR 0007.
- The trigger to look again is the first infrastructure code of an AWS Epic. The candidate then is MiniStack, as an opt-in
  profile beside the stack, never in place of RustFS, Postgres or Valkey in the default stack.
- The order then: S3, Secrets Manager and SSM Parameter Store first (no Docker socket); RDS, ElastiCache and ECS only in a CI job
  on a runner that is thrown away. ALB and EKS are not worth emulating for Elysion (see below).
- The infrastructure code it would test is **Terraform** (AWS provider v5 or v6) [R]. CloudFormation support is called partial by
  MiniStack itself [R], and the CDK deploys through CloudFormation.
- LocalStack is not chosen: what Elysion would test beyond S3 and secrets is behind a paid plan [LS-L].

Why not A now: the one AWS SDK path that exists is S3, which RustFS covers and `S3FileStoreTests` tests. The rest of MiniStack's
value is checking infrastructure code, and there is none. A fast-moving emulator would add updates and failures to CI for no
check that we have today.

## AWS target services

"Covers" is what the source says, not what was tried, except for S3. **RDS, ElastiCache, ECS and EKS need the Docker socket and
were not run: they are read in the documentation and source only.** Secrets Manager and ALB were not run either.

| AWS service                                                 | Covered by MiniStack                                                                                                                                                                                                                          | Not covered, or different                                                                                                                                                                                                                                                                                | With Terraform                                                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **S3** (today RustFS)                                       | Buckets, objects, copy, list, batch delete, multipart, versioning, policies; disk persistence with `S3_PERSIST=1` [R]. What `S3FileStore` does works [spike], but only if the AWS SDK resolves `us-east-1` or no region (see [Spike](#spike)) | State is shared across regions in an account [R]. Credentials and IAM are not checked unless `AUTH=true` [Sec], which the spike did not set                                                                                                                                                              | Bucket and its policy, with path-style addressing [R]                                            |
| **RDS for PostgreSQL** (today a Postgres container)         | `CreateDBInstance` starts a real Postgres container and returns its host and port [R]                                                                                                                                                         | No managed behavior (backups, failover, upgrades) follows from a container. The default version is 15.3 and the image is `postgres:<major>-alpine`, so Elysion's 18 must be asked for ([src] `services/rds.py`). RDS Proxy answers the API, but nothing listens [R]                                      | Instance, subnet group and parameter group exist in the API [R]; `terraform apply` was not tried |
| **ElastiCache (Valkey)** (today a Valkey container)         | `CreateCacheCluster` starts a real `valkey/valkey` container; an `AuthToken` becomes its password [R] [src] `services/elasticache.py`                                                                                                         | The README names Valkey 7.2, 8.0 and 8.1, and the default is 8.0; Elysion runs 9.1. A serverless cache is TLS-only and in cluster mode [R] [src]                                                                                                                                                         | Cluster, replication group, users [R]; not tried                                                 |
| **Secrets Manager** (and SSM Parameter Store; today `.env`) | Secrets with versions and resource policies; parameters including `SecureString` [R]. ECS tasks get `secrets` from both ([src] `services/ecs.py`)                                                                                             | Nothing in Elysion reads either service today, so only the infrastructure code and the injection into a task would be checked                                                                                                                                                                            | Secret and parameter [R]; not tried                                                              |
| **ALB (ELBv2)** (today Traefik)                             | Load balancers, listeners, rules, target groups, and a data plane that forwards HTTP to `instance`, `ip` and Lambda targets [R] [src] `services/alb.py`                                                                                       | WebSocket upgrades are only handled for API Gateway, AppSync Events and IoT and are closed for anything else ([src] `app.py`), so **board sync cannot be tested through it**. The listener is reached by a path prefix or a `*.alb.localhost` host [R]. It does not stand in for Traefik's configuration | The resources exist in the API [R]; not tried                                                    |
| **ECS**, one of two ways to run the apps                    | `RunTask` and services start real containers from the task definition [R]                                                                                                                                                                     | No Fargate behavior follows from containers on one Docker host. Not tried                                                                                                                                                                                                                                | "Full Terraform ECS coverage" is MiniStack's claim [R]; not tried                                |
| **EKS**, the other way                                      | A cluster is a real k3s container (`rancher/k3s:v1.31.4-k3s1` by default) that takes `kubectl` and Helm [R] [src] `services/eks.py`                                                                                                           | It is k3s, not EKS: add-ons only change their status [R]. For the Helm chart it gives nothing that kind does not                                                                                                                                                                                         | Cluster, node group, access entries [R]; not tried                                               |

Outside this list, Keycloak stays: Cognito is emulated [R], but replacing the identity provider is a different decision
(ADR 0014). No emulator replaces a test in a real AWS account.

Whether to run the apps on ECS or EKS is not decided here.

## Maturity and gaps

- **Age and releases:** the repository exists since 2026-03-24, and 1.0.0 is of the same day. There are 240 releases, seven of them
  in the last 30 days; the latest is 1.6.4 of 2026-12-22. About 5,300 stars, 577 forks [GH].
- **License:** MIT, "Copyright (c) 2026 MiniStack Contributors" [GH].
- **Who maintains it:** the GitHub organization `ministackorg` (MiniStack.org, created 2026-04-08). Most commits come from two
  accounts (575 and 265; the next has 85) [GH]. No company, support offer or release policy was found in the sources above.
- **Gaps it lists itself:**
  - S3 (and Aurora DSQL) are not region-isolated [R]. The S3 row of the same README says that a request for another region than
    the bucket's home is redirected, so test a two-region setup before relying on either.
  - CloudFormation fails on unsupported resource types (`CREATE_FAILED` or rollback) [R].
  - **KMS grants are stored and listed, but not evaluated** when other calls are authorized [R] [src] `services/kms.py`.
  - No authentication by default: any request is accepted and data is not encrypted; it is for local development and CI only [Sec].

## Security

- RDS, ElastiCache, ECS and EKS need `/var/run/docker.sock` of the host inside the MiniStack container [R] [Sec]. Access to the
  Docker daemon amounts to root on the host [Dk]; MiniStack calls it "container-level access to your host" [Sec].
- The k3s container of EKS runs with `--privileged` [R] [src] `services/eks.py`.
- With `AUTH=false`, the default, anybody who reaches port 4566 can start containers through it. MiniStack's port and those of the
  containers it starts are on every interface unless port 4566 is bound to loopback, and some accept connections without
  credentials [Sec].
- Security problems are reported as public GitHub issues [Sec].

So if it is adopted: publish on `127.0.0.1` only, pin the image by digest, no socket in the profile a developer starts by default,
and the socket only in a CI job on a throwaway runner.

## Spike

It ran on 2026-12-27 on Linux, Docker 29.10.2, at commit `6a59330`, without the Docker socket, without a volume (the image's two
declared volume paths were `tmpfs`), not privileged, on a free port of `127.0.0.1`. The container was removed afterwards.

- **Version:** MiniStack 1.6.3 (released 2026-12-18, the newest one at least seven days old),
  `ministackorg/ministack@sha256:b0ff5959b3ee059633857d43d10ae776411b66c026ada1751ff298d4ffd3bc50`.
- **Command:**

  ```sh
  docker run -d --name ministack-spike-908 -p 127.0.0.1::4566 \
    --tmpfs /docker-entrypoint-initaws.d --tmpfs /etc/localstack/init \
    ministackorg/ministack@sha256:b0ff5959b3ee059633857d43d10ae776411b66c026ada1751ff298d4ffd3bc50
  PORT=$(docker port ministack-spike-908 4566/tcp | head -1 | sed 's/.*://')
  AWS_REGION=us-east-1 ELYSION_TEST_S3_ENDPOINT=http://127.0.0.1:$PORT ELYSION_TEST_S3_ACCESS_KEY=test ELYSION_TEST_S3_SECRET_KEY=test \
    dotnet test apps/business-backend/tests/Elysion.BusinessBackend.Tests --filter FullyQualifiedName~S3FileStoreTests
  docker rm -f -v ministack-spike-908
  ```

- **Result:** passed, 1 of 1 (`Put_get_count_copy_and_delete_work_against_the_store`): creating the bucket twice, put, head, list
  with a prefix, get with content type and length, server-side copy and deleting many objects. `S3FileStore` was not changed.
- **Region:** the result holds only if the AWS SDK of the caller resolves no region or `us-east-1`. With `eu-central-1`, from
  `AWS_REGION` or `~/.aws/config`, the same test fails in `EnsureReadyAsync` (`AmazonS3Exception`, `MovedPermanently`):
  MiniStack creates the bucket in `eu-central-1`, while `S3FileStore` signs for `us-east-1`, so the next request is redirected.
  `AWS_REGION=us-east-1` in the command also overrides a configured region.
- **Not shown:** authorization (the keys are not checked), persistence, presigned URLs, multipart upload, anything with a second
  region.

## Consequences

- Nothing in the dev stack or CI changes, and there is no new dependency to keep up to date.
- The AWS Epic starts with a candidate and a known list of gaps. Its sources are a snapshot: check them again then, above all the
  version, the gaps and who maintains the project.
- Until then nothing checks AWS behavior besides the S3 calls against RustFS.
- If the owner wants A now instead, the follow-up work below applies at once; only items 1, 2 and 5 are useful without
  infrastructure code.

## Follow-up work

Issue: #1230, not a condition for 1.0.

1. A `ministack` profile in `docker-compose.yml`: image pinned by digest (and updated by Renovate), port on `127.0.0.1`, no Docker
   socket, `S3_PERSIST=1` with a volume of its own, and `AWS_REGION=us-east-1` for the service that calls it (see
   [Spike](#spike)).
2. A CI job that runs `S3FileStoreTests` against it, with `ELYSION_TEST_S3_ENDPOINT` and `AWS_REGION=us-east-1`.
3. Terraform for S3, Secrets Manager and SSM, applied against MiniStack in that job.
4. A second job, with the Docker socket on a throwaway runner, for RDS (PostgreSQL 18), ElastiCache (the Valkey version) and ECS.
5. A page in `docs/` that says how to start the profile and what it does not prove.
6. A check of the WebSocket path through the load balancer in a real AWS account, which the emulator cannot give.
