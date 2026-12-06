---
title: "ADR & Maintenance Log: Offline RHEL 10 VHDX Compaction & Rejection of WSL2 Sparse Mode (--allow-unsafe)"
date: 2026-12-06
author: "Lead DevSecOps Engineer"
tags: [adr, wsl2, rhel10, vhdx, diskpart, fstrim, storage-integrity, podman]
status: "Verified"
phase: "Sprint 2.1 Host Storage Maintenance"
---

## 1. Compaction Execution Summary (`DESKTOP-HFMIPUR`)
* **Pre-Maintenance State**: `L:\WSL\RHEL10\ext4.vhdx` stood at `37.57 GB` on NTFS (`WSL (L:)` at `4.21 GB` free) despite `podman image prune -f` and `sudo fstrim -v /` (`980.7 GiB` trimmed) reducing internal `/dev/sdd` usage to `22 GB`.
* **Offline Compaction**: Executed `wsl --shutdown` (confirming `Ubuntu`, `docker-desktop`, and `RHEL10` all `Stopped`), then ran elevated `Microsoft DiskPart 10.0.26100.1150` (`select vdisk` -> `attach vdisk readonly` -> `compact vdisk` -> `detach vdisk`), completing `100%` cleanly.
* **Verified Post-Compaction Metrics**:
  * `L:\WSL\RHEL10\ext4.vhdx`: `37.57 GB` -> **`26.25 GB`** (**`11.32 GB` reclaimed**).
  * `WSL (L:)` Volume Headroom: `4.21 GB` -> **`15.63 GB` free of `78.12 GB`**.

## 2. Architectural Decision: Rejecting `--set-sparse true --allow-unsafe`
* **Trigger**: Running `wsl --manage RHEL10 --set-sparse true` returned `Error code: Wsl/Service/E_INVALIDARG`, warning that sparse VHD support is disabled by Microsoft due to potential data corruption unless forced with `--allow-unsafe`.
* **Decision**: Explicitly declined `--allow-unsafe`. Container build hosts (`podman build` / `overlayfs` / Redis) generate high-churn random writes where NTFS sparse hole-punching poses unacceptable `ext4` corruption risk.
* **Ongoing Storage Policy**: Standardize on layer-cached builds (reserving `--no-cache` strictly for dependency upgrades), routine `podman image prune -f`, and periodic offline `fstrim` + `diskpart compact vdisk` maintenance windows.
