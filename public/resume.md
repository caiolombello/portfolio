# Caio Barbieri

Senior Site Reliability Engineer (SRE) | Cloud & Platform Engineering
Campinas, São Paulo, Brazil
Email: caio@lombello.com
Phone: +55 (19) 99615-3687
LinkedIn: https://linkedin.com/in/caiolvbarbieri
GitHub: https://github.com/caiolombello

## About

SRE and cloud engineer with 4+ years of experience in Kubernetes, AWS and infrastructure automation. In client environments I build platforms with Terraform, EKS and GitOps and look after their security: SIEM, egress control, JIT access, least-privilege IAM and incident response. I also build internal and open-source tools. AWS Certified Security – Specialty and Solutions Architect – Associate.

## Professional Experience

### Site Reliability Engineer (SRE) | Cloud Engineer — Opsteam
Aug 2025 – Present

- Migrated self-hosted GitLab and its CI runners to Amazon EKS, including controlled upgrades, S3 integration and post-migration validation of 131 projects and CI/CD pipelines.
- Upgraded 13 Kubernetes clusters across development, staging, production and shared services, including Karpenter and node pool updates.
- Implemented AWS platform foundations with Terraform and EKS (shared services, private connectivity and environment isolation) and built reusable Terraform modules, Helm charts and Backstage templates, delivered through GitOps with Argo CD, GitHub Actions and GitLab CI.
- Deployed a SIEM on Amazon OpenSearch in production and extended it to non-production, bringing together CloudTrail, GitLab and ingress controller logs, with detections versioned as code and alerts routed to the NOC.
- Investigated and contained security incidents with resource isolation and evidence preservation, including a credential and access review across more than 30 AWS accounts using CloudTrail, IAM, OIDC, GuardDuty and edge logs.
- Restricted egress traffic with AWS Network Firewall policies managed in Terraform and Firewall Manager, taken all the way to block mode, and rolled out zero-trust access with NetBird to internal tools and EKS endpoints.
- Took to production an internal JIT access platform for client environments, with a request and approval flow, a Go CLI with device login and WebAuthn, and an MCP server that only serves metrics to people with active access.
- Strengthened least-privilege IAM, federated access and CI/CD authentication with OIDC; in staging, replaced administrative ECS task permissions with minimal policies.
- Centralized logs from 2 AWS regions in Loki on EKS, integrating CloudWatch/Kinesis and ECS FireLens; migrated Grafana dashboards and tuned alerts.
- Built internal tools for tenant isolation and AI-assisted pull request review, and contributed to a Go proxy that inspects uploads in production on EKS.
- Delivered efficiency improvements with gp3 EBS volumes and removal of unused infrastructure; produced architecture and cost assessments.

### Senior DevOps Analyst — Vertigo Tecnologia
Jun 2025 – Aug 2025

- Led the technical delivery of a cloud-native platform foundation, from architecture to implementation, with reusable infrastructure-as-code templates and Argo CD.
- Integrated Keycloak and Backstage and implemented centralized observability across Kubernetes clusters on AWS and Oracle Cloud.

### Mid-level DevOps Analyst — Vertigo Tecnologia
Sep 2024 – Jul 2025

- Built infrastructure automation and CI/CD pipelines for clients, plus templates, plugins and customizations for the internal VeeCode platform.
- Implemented observability solutions and AI-powered tools for operational workflows, while working in DevOps consulting.

### Junior DevOps Analyst — Vertigo Tecnologia
Oct 2022 – Sep 2024

- Implemented monitoring with Grafana, Prometheus, Loki and Alertmanager, routing alerts to Microsoft Teams.
- Built Terraform automation, Helm charts, Dockerfiles and Bamboo / Shell pipelines for Node.js applications.
- Administered HashiCorp Vault, Consul, Redis and RabbitMQ and implemented least-privilege controls on AWS.

### DevOps Intern — Vertigo Tecnologia
Feb 2022 – Oct 2022

- Automated the migration of 200+ repositories from GitLab.com to self-hosted GitLab in about an hour, using Python and the GitLab API.
- Deployed GitLab on DigitalOcean Kubernetes with Helm, customized deployment templates, built CI/CD pipelines and containerized applications.

## Open-source projects

- **[FalaTrace](https://github.com/caiolombello/falatrace):** Records, transcribes and organizes meetings on Linux and macOS. The AI completes your notes, and every line it writes cites the moment of the recording it came from.
- **[Nulavio](https://github.com/nulavio/nulavio):** An open-source browser for Linux, built from the Firefox source: tracking protection from the first launch, profiles encrypted on disk and no telemetry.
- **[bornage](https://github.com/caiolombello/bornage):** A read-only AWS inventory CLI and MCP server for people and terminal agents. You name the accounts; every answer says what was read and what was left out.
- **[QuotaLantern](https://github.com/caiolombello/quotalantern):** A Linux tray app that shows usage, limits, resets and costs of AI subscriptions, and never turns a missing reading into zero.
- **[Orla Desktop](https://github.com/caiolombello/orla-desktop):** A dock for KDE Plasma with profiles, themes and widgets: apps, windows, media, calendar and Pomodoro in one place, with every change reversible.

## Skills

- **Cloud and infrastructure:** AWS (EKS, ECS, EC2, VPC, S3, RDS, KMS), Oracle Cloud, DigitalOcean, Cloudflare
- **Containers and IaC:** Kubernetes, Docker, Terraform, Helm, Karpenter
- **Delivery and platforms:** CI/CD, GitOps, Argo CD, GitHub Actions, GitLab CI, Backstage
- **Observability:** Grafana, Prometheus, Loki, Amazon OpenSearch, VictoriaMetrics, CloudWatch, Alertmanager
- **Security:** SIEM, Amazon GuardDuty, IAM, OIDC, SSO, Keycloak, HashiCorp Vault, Network segmentation, AWS Network Firewall, Zero trust (NetBird), JIT access, Incident response
- **Automation:** Python, Go (Golang), Bash / Shell, MCP (Model Context Protocol), Linux

## Education

### Bachelor in Information Systems — Universidade Estácio de Sá
Mar 2022 – Dec 2025

## Certifications

- [AWS Certified Security – Specialty](https://www.credly.com/badges/28a2cfc2-c793-45e4-8c73-e0c3db78994c) — Amazon Web Services · 2026
- [AWS Certified Solutions Architect – Associate](https://www.credly.com/badges/f601b3dc-72cc-4ff0-91be-c73a87008988) — Amazon Web Services · 2025
- [AWS Certified Cloud Practitioner](https://www.credly.com/badges/4198477d-41d3-4d27-bb23-a0d81d881627) — Amazon Web Services · 2022

## Training badges

- [AWS Knowledge: Amazon EKS](https://www.credly.com/badges/5ee3bee2-e647-41d6-a59c-bc0fa35ae26d) — Amazon Web Services · 2024
- [LFS169: Introduction to GitOps](https://www.credly.com/badges/9957c6eb-c97a-4aed-bfb2-bd9be8e2d228) — The Linux Foundation · 2023

## Languages

- Portuguese: Native
- English: Professional proficiency
