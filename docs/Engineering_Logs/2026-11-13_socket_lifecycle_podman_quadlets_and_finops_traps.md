---
title: "Architecture Deep-Dive: SSE Socket Lifecycles vs. Redis TTLs, Rootless Podman K8s Parity, & Hybrid FinOps Guardrails"
date: 2026-11-13
author: "Lead DevSecOps Engineer"
tags: [sse, redis, podman, kubernetes, finops, aws-landing-zone, nextjs, fastapi, rhel10]
status: "Verified"
phase: "Sprint 2 Architecture & FinOps Governance"
---

## 1. Orchestration Decision: Rootless Podman vs. Full Kubernetes Cluster
* **Context**: Evaluated migrating the 5-container ForRad stack on Proxmox VM 100 (`192.168.50.101`) to a full Kubernetes distribution (k3s / OpenShift) versus retaining Rootless Podman.
* **Decision**: Retain **Rootless Podman** for runtime execution and utilize `podman kube generate` / Systemd Quadlets for declarative Kubernetes YAML parity.
* **Rationale**: A full Kubernetes control plane (`kube-apiserver`, `etcd`, `kubelet`, CNI) consumes 1.5–2.5 GB of RAM at idle and introduces continuous disk write amplification on a single-node homelab VM. Rootless Podman executes the identical UBI 9 and Next.js standalone OCI images in ~180 MB of RAM while supporting native Kubernetes Pod YAML generation (`podman kube generate`).

## 2. State Machine Separation: Redis Cache-Aside TTLs vs. SSE Socket Teardown
A critical distinction exists between data caching lifecycles and persistent transport lifecycles:
1. **Plane A — Data RAM & Upstream Rate-Limit Protection (`Redis TTL`)**:
   * Keys `forrad:alerts:active` (`EX 300`) and `forrad:telemetry:current` (`EX 60`) govern in-memory JSON payload retention and prevent upstream NOAA/NWS polling stampedes.
   * Expiring a Redis key frees memory in `forrad-redis` but does **not** terminate open HTTP/2 SSE streams.
2. **Plane B — Persistent TCP/SSE Stream Teardown (`EventSource` + ASGI Reaper)**:
   * **Backend Reaper (`alerts_sse.py`)**: Continuously evaluates `await request.is_disconnected()` and executes `await pubsub.unsubscribe("forrad:alerts:stream")` inside a `finally:` block upon receiving a client TCP `FIN`/`RST`.
   * **Frontend Reaper (`hooks/useAlertStream.ts`)**: Enforces `eventSource.close()` inside the React `useEffect` cleanup closure so React 18+ StrictMode double-mounts and component unmounts immediately sever redundant TCP sockets.
   * **Verification Command**: `podman exec forrad-redis redis-cli PUBSUB NUMSUB forrad:alerts:stream` verifies active subscriber count in real time.

## 3. Five Hybrid Edge-to-Cloud FinOps Guardrails (`< $1.00/mo` Tripwire)
When connecting Proxmox VM 100 to the AWS Workload Spoke (`forrad-dev` / `forrad-prod`) in Sprint 4:
1. **No High-Frequency S3 `PUT` Loops**: Gate S3 archival strictly on SHA-256 alert digest mutations and 1x/day compacted daily archives to avoid `$0.005 / 1,000 PUT` micro-billing accumulation.
2. **AWS Owned Encryption Keys Only (`$0.00/mo`)**: Enforce `SSE-S3` (`AES256`) and DynamoDB default encryption, avoiding `$1.00/month` KMS Customer Managed Keys (`aws_kms_key`).
3. **Zero VPC Interface Endpoints or NAT Gateways**: Route outbound X.509 mTLS sync traffic directly to regional AWS TLS endpoints (`s3.us-east-1.amazonaws.com`), avoiding `$7.20/mo/AZ` PrivateLink and `$32.40/mo` NAT Gateway charges.
4. **IAM Roles Anywhere STS Caching & External Root CA**: Cache 1-hour STS session tokens locally for 50 minutes and maintain the self-managed OpenSSL Root CA Trust Anchor (`$0.00/mo`) rather than AWS Private CA (`$400.00/mo`).
5. **S3 Multipart & CloudWatch Retention Caps**: Enforce `abort_incomplete_multipart_upload = 1 day` on S3 buckets and `retention_in_days = 7` on all CloudWatch log groups.
