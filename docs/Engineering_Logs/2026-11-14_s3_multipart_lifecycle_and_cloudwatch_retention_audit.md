---
title: "FinOps Storage Guardrails: S3 Multipart Ghost-Storage Reaping & CloudWatch 7-Day Ring Buffer"
date: 2026-11-14
author: "Lead DevSecOps Engineer"
tags: [finops, s3, lifecycle, multipart-upload, cloudwatch, checkov, terraform, rhel10]
status: "Staged"
phase: "Cloud Governance & FinOps Optimization"
---

## 1. CloudWatch Logs 7-Day Sliding Window (`retention_in_days = 7`)
* **Context**: Audited CloudWatch Log Group configurations against the AWS Always-Free Tier (5 GB/month ingestion + 5 GB cumulative archived storage).
* **Architectural Justification**: By default, AWS CloudWatch Log Groups set retention to `Never Expire`, causing daily operational logs to accumulate monotonically until total stored volume breaches the 5 GB cumulative free-tier ceiling (`$0.03/GB/month`). Enforcing `retention_in_days = 7` creates a deterministic 7-day ring buffer where Day 8 automatically purges Day 1 at `$0.00` API cost, eliminating long-term storage drift while local real-time observability remains hosted in Next.js/Recharts and Rootless Podman logs.

## 2. Remediating the S3 Incomplete Multipart Upload "Ghost Storage" Trap (`CKV_AWS_300`)
* **Vulnerability & Cost Vector**: Python `boto3` (`s3transfer`) automatically transitions object uploads (`s3.upload_file` / `upload_fileobj`) from atomic `PutObject` calls to Multipart Uploads (`CreateMultipartUpload` -> `UploadPart` -> `CompleteMultipartUpload`) whenever payload size reaches 8 MB (such as ADR-006 Claim-Check NEXRAD Level II radial volumes or compacted Apache Parquet archives). If a WAN drop or container restart interrupts transfer prior to `CompleteMultipartUpload`, orphaned parts remain invisible to standard `aws s3 ls` queries (`ListObjectsV2`) while incurring continuous `$0.023/GB/month` storage charges.
* **Declarative Remediation**: Added `aws_s3_bucket_lifecycle_configuration` with `filter {}`, `abort_incomplete_multipart_upload { days_after_initiation = 1 }`, and `noncurrent_version_expiration { noncurrent_days = 30 }` to `bootstrap/main.tf` (and audited workload buckets across `governance/` and `spoke-vending/`), ensuring S3 automatically reaps stranded multipart segments within 24 hours for `$0.00/month` and satisfies Checkov rule `CKV_AWS_300`.
