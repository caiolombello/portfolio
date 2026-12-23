# Caio Barbieri

Senior Site Reliability Engineer (SRE) | Cloud & Platform Engineering
Campinas, São Paulo, Brasil
Email: caio@lombello.com
Phone: +55 (19) 99615-3687
LinkedIn: https://linkedin.com/in/caiolvbarbieri
GitHub: https://github.com/caiolombello

## Sobre

Engenheiro de SRE e cloud com mais de 4 anos de experiência em Kubernetes, AWS e automação de infraestrutura. Em ambientes de clientes, construo plataformas com Terraform, EKS e GitOps e cuido da segurança delas: SIEM, controle de saída de rede, acesso JIT, IAM de menor privilégio e resposta a incidentes. Também desenvolvo ferramentas internas e open source. Certificações AWS Security - Specialty e Solutions Architect - Associate.

## Experiência Profissional

### Site Reliability Engineer (SRE) | Cloud Engineer — Opsteam
ago 2025 – atual

- Migrei o GitLab self-hosted e os runners de CI para Amazon EKS, incluindo upgrades controlados, integração com S3 e validação de 131 projetos e pipelines de CI/CD após a migração.
- Atualizei 13 clusters Kubernetes em desenvolvimento, homologação, produção e serviços compartilhados, incluindo atualizações do Karpenter e dos node pools.
- Implementei fundações de plataforma AWS com Terraform e EKS (serviços compartilhados, conectividade privada e isolamento de ambientes) e criei módulos Terraform, Helm charts e templates Backstage reutilizáveis, entregues por GitOps com Argo CD, GitHub Actions e GitLab CI.
- Implantei um SIEM no Amazon OpenSearch em produção e o estendi aos ambientes de não produção, reunindo logs do CloudTrail, do GitLab e dos ingress controllers, com detecções versionadas como código e alertas encaminhados ao NOC.
- Investiguei e contive incidentes de segurança com isolamento de recursos e preservação de evidências, incluindo uma verificação de credenciais e acessos em mais de 30 contas AWS com CloudTrail, IAM, OIDC, GuardDuty e logs de borda.
- Restringi o tráfego de saída com políticas do AWS Network Firewall gerenciadas em Terraform e Firewall Manager, levadas até o modo de bloqueio, e implantei acesso zero trust com NetBird a ferramentas internas e endpoints do EKS.
- Levei à produção uma plataforma interna de acesso JIT a ambientes de clientes, com fluxo de solicitação e aprovação, CLI em Go com login por dispositivo e WebAuthn e um servidor MCP que só libera métricas a quem tem acesso ativo.
- Reforcei IAM de menor privilégio, acesso federado e autenticação de CI/CD com OIDC; em homologação, substituí permissões administrativas de tarefas ECS por políticas mínimas.
- Centralizei logs de 2 regiões AWS no Loki em EKS, integrando CloudWatch/Kinesis e ECS FireLens; migrei dashboards Grafana e refinei alertas.
- Desenvolvi ferramentas internas para isolamento por tenant e revisão de pull requests com IA, e contribuí para um proxy em Go que inspeciona uploads em produção no EKS.
- Implementei melhorias de eficiência com volumes EBS gp3 e remoção de infraestrutura sem uso; produzi avaliações de arquitetura e custos.

### Analista DevOps Sênior — Vertigo Tecnologia
jun 2025 – ago 2025

- Liderei a entrega técnica de uma fundação de plataforma cloud-native, da arquitetura à implementação, com templates reutilizáveis de infraestrutura como código e Argo CD.
- Integrei Keycloak e Backstage e implementei observabilidade centralizada entre clusters Kubernetes em AWS e Oracle Cloud.

### Analista DevOps Pleno — Vertigo Tecnologia
set 2024 – jul 2025

- Desenvolvi automações de infraestrutura e pipelines CI/CD para clientes, além de templates, plugins e customizações na plataforma interna VeeCode.
- Implementei soluções de observabilidade e ferramentas com IA para fluxos operacionais, com atuação em consultoria DevOps.

### Analista DevOps Júnior — Vertigo Tecnologia
out 2022 – set 2024

- Implementei monitoramento com Grafana, Prometheus, Loki e Alertmanager, integrando alertas ao Microsoft Teams.
- Desenvolvi automações Terraform, Helm charts, Dockerfiles e pipelines Bamboo / Shell para aplicações Node.js.
- Administrei HashiCorp Vault, Consul, Redis e RabbitMQ e implementei controles de menor privilégio na AWS.

### Estagiário DevOps — Vertigo Tecnologia
fev 2022 – out 2022

- Automatizei a migração de mais de 200 repositórios do GitLab.com para GitLab self-hosted em aproximadamente uma hora, usando Python e a API do GitLab.
- Implantei GitLab no Kubernetes da DigitalOcean com Helm, customizei templates de implantação, desenvolvi pipelines CI/CD e realizei a conteinerização de aplicações.

## Projetos open source

- **[FalaTrace](https://github.com/caiolombello/falatrace):** Grava, transcreve e organiza reuniões no Linux e no macOS. A IA completa as suas anotações e cada linha que ela escreve cita o momento da gravação de onde saiu.
- **[Nulavio](https://github.com/nulavio/nulavio):** Navegador open source para Linux, construído a partir do código do Firefox: proteção contra rastreamento desde a primeira abertura, perfis cifrados no disco e nenhuma telemetria.
- **[bornage](https://github.com/caiolombello/bornage):** CLI e servidor MCP de inventário AWS, somente leitura, para pessoas e agentes de terminal. Você nomeia as contas; cada resposta diz o que foi lido e o que ficou de fora.
- **[QuotaLantern](https://github.com/caiolombello/quotalantern):** App de bandeja para Linux que mostra uso, limites, resets e custos das assinaturas de IA, sem nunca transformar uma leitura ausente em zero.
- **[Orla Desktop](https://github.com/caiolombello/orla-desktop):** Dock para o KDE Plasma com perfis, temas e widgets: aplicativos, janelas, mídia, calendário e Pomodoro em um só lugar, com tudo reversível.

## Habilidades

- **Cloud e infraestrutura:** AWS (EKS, ECS, EC2, VPC, S3, RDS, KMS), Oracle Cloud, DigitalOcean, Cloudflare
- **Containers e IaC:** Kubernetes, Docker, Terraform, Helm, Karpenter
- **Entrega e plataformas:** CI/CD, GitOps, Argo CD, GitHub Actions, GitLab CI, Backstage
- **Observabilidade:** Grafana, Prometheus, Loki, Amazon OpenSearch, VictoriaMetrics, CloudWatch, Alertmanager
- **Segurança:** SIEM, Amazon GuardDuty, IAM, OIDC, SSO, Keycloak, HashiCorp Vault, Segmentação de rede, AWS Network Firewall, Zero trust (NetBird), Acesso JIT, Resposta a incidentes
- **Automação:** Python, Go (Golang), Bash / Shell, MCP (Model Context Protocol), Linux

## Educação

### Bacharelado em Sistemas de Informação — Universidade Estácio de Sá
mar 2022 – dez 2025

## Certificações

- [AWS Certified Security – Specialty](https://www.credly.com/badges/28a2cfc2-c793-45e4-8c73-e0c3db78994c) — Amazon Web Services · 2026
- [AWS Certified Solutions Architect – Associate](https://www.credly.com/badges/f601b3dc-72cc-4ff0-91be-c73a87008988) — Amazon Web Services · 2025
- [AWS Certified Cloud Practitioner](https://www.credly.com/badges/4198477d-41d3-4d27-bb23-a0d81d881627) — Amazon Web Services · 2022

## Cursos e badges

- [AWS Knowledge: Amazon EKS](https://www.credly.com/badges/5ee3bee2-e647-41d6-a59c-bc0fa35ae26d) — Amazon Web Services · 2024
- [LFS169: Introduction to GitOps](https://www.credly.com/badges/9957c6eb-c97a-4aed-bfb2-bd9be8e2d228) — The Linux Foundation · 2023

## Idiomas

- Português: Nativo
- Inglês: Proficiência profissional
