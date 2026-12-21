/**
 * Certification registry: identity and numbers of every exam. A new exam is
 * data only, never page code: see "Adding a new exam" in AGENTS.md. Company
 * facts live in providers.json, page text in <cert-code>/exam.json.
 *
 * Build scripts read this file with a pattern, so an entry stays a plain
 * literal: single quotes, one domain per line, no apostrophe in a name, and
 * `status` above any object that spans lines (the domains list is fine).
 */
import providers from './providers.json' with { type: 'json' }

export interface CertDomain {
  id: number
  name: string
  questionCount: number
  /** Proportion of the mock exam (0.24 = 24%) */
  examProportion: number
  /**
   * Official exam-guide weight for this domain, expressed as a whole-number
   * percent (e.g. 24 = 24% of the scored exam). Distinct from
   * `examProportion`, which drives our mock-exam question mix: `weight` mirrors
   * the published AWS exam guide verbatim and feeds the Domain_Landing intro
   * sentence ("... {weight}% of the scored exam"). Optional: populated only for
   * active certs whose weights have been verified against the guide. (R23.4)
   */
  weight?: number
  /** Weight as the vendor prints it when it is a range, e.g. '25 to 30%'. Shown in place of the single percent. */
  weightRange?: string
  /**
   * Inclusive range of exam-guide task statements covered by this domain, e.g.
   * '1.1–1.4'. Sourced from the official AWS exam guide's task-statement
   * numbering (domain N -> 'N.1–N.x'). Surfaced in the Domain_Landing intro
   * sentence. Optional: populated only for active certs verified against the
   * guide. (R23.4)
   */
  taskRange?: string
  /**
   * One-sentence, domain-specific summary of what this exam domain covers.
   * Drives the unique intro paragraph on each Domain_Landing so the 9 pages do
   * not share templated boilerplate (genuine per-page content for readers and
   * for SEO uniqueness). Written from the official exam-guide task statements;
   * no marketing language, no keyword stuffing. Optional: active domains only.
   */
  blurb?: string
}

/**
 * Cloud provider that owns the cert. Used to namespace URLs as
 * `/<provider>/<cert-code>` and to group certs in switchers, sitemaps, and
 * provider landing pages. A company is one entry in providers.json.
 */
export type CertProvider = keyof typeof providers

/**
 * Difficulty tier mirroring vendor classifications. Drives ordering in cert
 * lists (foundational first) and feeds into JSON-LD `educationalLevel`.
 */
export type CertLevel = 'foundational' | 'associate' | 'professional' | 'specialty'

/**
 * Task statement from the official exam guide. Each AWS exam guide breaks
 * each domain into 2-4 numbered task statements (e.g. '1.1', '1.2'). Tagging
 * questions with their task statement enables granular coverage reports,
 * exam-guide-update diffs, and (eventually) practice-by-task-statement
 * filtering in the UI. Optional per cert: opt-in for new banks where the
 * tagging work has been done; older banks (CLF-C02) ignore it.
 *
 * Task statement names are reproduced verbatim from the AWS exam guide for
 * fidelity; verify against the latest published guide when adding a cert.
 */
export interface TaskStatement {
  /** Task ID, e.g. '1.1', '3.4'. */
  id: string
  /** Domain this task belongs to. Must match an entry in `domains`. */
  domainId: number
  /** Task statement name from the AWS exam guide. */
  name: string
}

/**
 * Structured exam-format facts for the "How Our Practice Exams Match the Real
 * Exam" comparison table (`ExamRealismTable.astro`) and any other surface that
 * needs the published exam logistics in one object. Mirrors the official AWS
 * exam guide verbatim. Optional on `Certification`: populated only for active
 * certs whose format has been verified (coming-soon certs omit it rather than
 * carry placeholder data). (R23.1, R23.4)
 */
export interface ExamFormat {
  /** Number of questions on the real exam (scored + unscored). Absent when the vendor does not publish it. */
  questionCount?: number
  /** What the vendor says instead of a count, in its own terms. */
  questionCountNote?: string
  /** Time allotted for the real exam, in minutes. */
  timeMinutes: number
  /** Scaled score required to pass. */
  passingScore: number
  /** Scaled-score range, e.g. '100-1000'. */
  scoringScale: string
  /**
   * Question formats used by the REAL exam, e.g. 'single-select',
   * 'multi-select', 'ordering', 'matching'. Mirrors the official
   * AWS exam guide verbatim — may include formats CloudCertPrep does not yet
   * offer. Absent when the vendor does not publish them.
   */
  questionTypes?: string[]
  /** What the vendor says instead of a list of types. */
  questionTypesNote?: string
  /**
   * Question formats CloudCertPrep's practice bank ACTUALLY offers today.
   * Distinct from `questionTypes` so the ExamRealismTable does not claim parity
   * on formats not yet built for a given cert. The engine supports single,
   * multi, ordering, and matching; set this only when a cert advertises a format
   * its bank does not yet contain. Omit to default to `questionTypes` (full parity).
   */
  practiceQuestionTypes?: string[]
}

export interface Certification {
  code: string
  /** Cloud provider (e.g. AWS, Azure, GCP). Drives URL prefix and grouping. */
  provider: CertProvider
  /** Difficulty tier. Used for ordering and JSON-LD `educationalLevel`. */
  level: CertLevel
  name: string
  shortName: string
  examQuestionCount: number
  examTimeSeconds: number
  passingScore: number
  domains: CertDomain[]
  /**
   * - 'active'     : live, listed and indexed.
   * - 'coming-soon': listed with a noindex landing, no practice pages.
   * - 'local'      : playable by direct URL only. Left out of
   *   `CERTIFICATION_LIST`, so it is listed nowhere (switcher, home, counts,
   *   sitemap, llms.txt) and never indexed. `CERTIFICATIONS[code]` and
   *   `getCertByPath` still resolve it. AZ-900 while its bank is built.
   */
  status: 'active' | 'coming-soon' | 'local'
  /**
   * Exam-guide version this bank is aligned to, e.g. 'AIF-C01 (1.1, April 2026)'
   * when AWS publishes a version, or a bare code like 'CLF-C02' when the guide
   * carries no version number. Surfaced by `LastUpdatedStamp` on Cert_Landings
   * and Domain_Landings so the alignment line renders a concrete reference
   * rather than just a build date (R17.5).
   */
  examGuideVersion?: string
  /**
   * Canonical URL of the official AWS exam guide (HTML) this bank aligns to.
   * Rendered as an outbound `rel="noopener"` citation by `LastUpdatedStamp` on
   * Cert_Landings and Domain_Landings — an authoritative outbound link that
   * doubles as an E-E-A-T / LLM-trust signal. Populated for active certs whose
   * guide URL has been verified. (R17.5)
   */
  examGuideUrl?: string
  /**
   * Optional structured exam-format facts (question count, time, scoring,
   * question types) sourced from the official AWS exam guide. Drives the
   * `ExamRealismTable` comparison on Cert_Landings. Populated for active certs
   * only (CLF-C02, AIF-C01 today); coming-soon certs omit it. (R23.1, R23.4)
   */
  examFormat?: ExamFormat
  /**
   * Optional list of task statements for this cert. Present only when the
   * bank is being tagged at task-statement granularity (AIF-C01 today;
   * CLF-C02 may opt in later). When defined, the validator and (future) UI
   * conditionally enable task-statement features.
   */
  taskStatements?: TaskStatement[]
  /**
   * Optional controlled vocabulary of in-scope AWS services for this cert.
   * Questions tag themselves with one or more entries from this list via
   * `Question.services`. The validator rejects unknown values to prevent
   * tag creep (e.g. `'Bedrock'` vs `'Amazon Bedrock'`). Cert-scoped because
   * scope differs by exam (AIF-C01 covers AI/ML services; CLF-C02 covers
   * the broader AWS surface).
   */
  services?: string[]
  /**
   * One point per correct part instead of all or nothing: yesno one per
   * statement, matching one per row, choose n one per correct pick (see
   * `scoreParts` in lib/scoring). A simulation choice.
   * AZ-900 only; the AWS exams leave it unset and stay all or nothing.
   */
  partialCredit?: boolean
  /**
   * Warn before leaving a question with no answer or only part of one, as
   * Microsoft's exam does. AZ-900 only.
   */
  incompleteWarning?: boolean
  /**
   * `passingScore` is shown as a labelled practice benchmark, not a pass mark:
   * Microsoft's 1 to 1,000 scale is not 70 percent correct. AZ-900 only.
   */
  scoreIsBenchmark?: boolean
  /** The vendor's own score scale, named in the note after a benchmark mock. */
  vendorScale?: string
  /** Short link text in the footer; `name` when absent. */
  footerLabel?: string
  /** Question check: exact number of statements of a yes/no question (2 to 5 when absent). */
  yesnoRows?: number
  /** Question check: every question needs a learnUrl and an explanation. */
  learnUrlRequired?: boolean
  /**
   * Share of each question format in a mock exam, drawn inside the exact
   * domain split (share per format). `dropdown` is a single shown as
   * a dropdown sentence; `single` is every other single. Domain practice
   * ignores it and draws from all questions. AZ-900 only; without it the
   * mock draws per domain only, as the AWS exams always have.
   */
  formatTargets?: { single: number; multi: number; yesno: number; dropdown: number; matching: number }
  /**
   * Whether attempts of this cert are saved to a signed-in account (attempt
   * rows, practice answers, the guest snapshot flushed at sign-in) and whether
   * the sign-in nudges show. Unset means yes, as for the AWS exams. `false`
   * keeps saving off even while the cert is live: AZ-900 at launch, until
   * its formats and points have been checked against the live schema. Read it
   * through `savesAttempts`; `status` decides listing only.
   */
  saveAttempts?: boolean
}

export const CERTIFICATIONS: Record<string, Certification> = {
  'clf-c02': {
    code: 'clf-c02',
    provider: 'aws',
    level: 'foundational',
    name: 'AWS Cloud Practitioner',
    shortName: 'CLF-C02',
    examQuestionCount: 65,
    examTimeSeconds: 90 * 60,
    passingScore: 700,
    // Short skill-area names so the page URLs and headings carry the keyword
    // (/azure/az-900/cloud-concepts). Microsoft's own full names are the
    // "Describe ..." forms in its study guide; the pages print them once.
    domains: [
      { id: 1, name: 'Cloud Concepts', questionCount: 187, examProportion: 0.24, weight: 24, taskRange: '1.1-1.4', blurb: 'what the AWS Cloud offers, the Cloud Adoption Framework, and core design ideas like elasticity, high availability, and why cloud can cost less than your own servers' },
      { id: 2, name: 'Security & Compliance', questionCount: 247, examProportion: 0.30, weight: 30, taskRange: '2.1-2.4', blurb: 'the AWS shared responsibility model, identity and access management, encryption, and the AWS tools that keep cloud workloads secure and compliant' },
      { id: 3, name: 'Cloud Technology & Services', questionCount: 384, examProportion: 0.34, weight: 34, taskRange: '3.1-3.8', blurb: 'the main AWS compute, storage, networking, and database services, the ways to deploy and run workloads on AWS, and how to pick the right service for a job' },
      { id: 4, name: 'Billing, Pricing & Support', questionCount: 232, examProportion: 0.12, weight: 12, taskRange: '4.1-4.3', blurb: 'how AWS pricing works, the free tier, the tools for tracking and managing costs, and the support plans AWS customers can choose from' },
    ],
    footerLabel: 'Cloud Practitioner',
    status: 'active',
    // AWS publishes no version number or change-history for the CLF-C02 exam
    // guide (verified against the official PDF: no version, no date beyond a
    // bare "2026"). No parens -> LastUpdatedStamp renders "Aligned to the
    // CLF-C02 exam guide — last verified <build date>" with no fabricated
    // version. (R17.5)
    examGuideVersion: 'CLF-C02',
    examGuideUrl: 'https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/cloud-practitioner-02.html',
    examFormat: {
      questionCount: 65,
      timeMinutes: 90,
      passingScore: 700,
      scoringScale: '100-1000',
      questionTypes: ['multiple choice', 'multiple response'],
    },
    // Task statements verbatim from the AWS CLF-C02 exam guide content outline.
    // Domain 3 spans 3.1-3.8 and Domain 4 spans 4.1-4.3 in the official guide
    // (the domain `taskRange` fields above match). Verify against the latest
    // published guide when AWS updates the exam.
    taskStatements: [
      { id: '1.1', domainId: 1, name: 'Define the benefits of the AWS Cloud' },
      { id: '1.2', domainId: 1, name: 'Identify design principles of the AWS Cloud' },
      { id: '1.3', domainId: 1, name: 'Understand the benefits of and strategies for migration to the AWS Cloud' },
      { id: '1.4', domainId: 1, name: 'Understand concepts of cloud economics' },
      { id: '2.1', domainId: 2, name: 'Understand the AWS shared responsibility model' },
      { id: '2.2', domainId: 2, name: 'Understand AWS Cloud security, governance, and compliance concepts' },
      { id: '2.3', domainId: 2, name: 'Identify AWS access management capabilities' },
      { id: '2.4', domainId: 2, name: 'Identify components and resources for security' },
      { id: '3.1', domainId: 3, name: 'Define methods of deploying and operating in the AWS Cloud' },
      { id: '3.2', domainId: 3, name: 'Define the AWS global infrastructure' },
      { id: '3.3', domainId: 3, name: 'Identify AWS compute services' },
      { id: '3.4', domainId: 3, name: 'Identify AWS database services' },
      { id: '3.5', domainId: 3, name: 'Identify AWS network services' },
      { id: '3.6', domainId: 3, name: 'Identify AWS storage services' },
      { id: '3.7', domainId: 3, name: 'Identify AWS artificial intelligence and machine learning (AI/ML) services and analytics services' },
      { id: '3.8', domainId: 3, name: 'Identify services from other in-scope AWS service categories' },
      { id: '4.1', domainId: 4, name: 'Compare AWS pricing models' },
      { id: '4.2', domainId: 4, name: 'Understand resources for billing, budget, and cost management' },
      { id: '4.3', domainId: 4, name: 'Identify AWS technical resources and AWS Support options' },
    ],
    // In-scope AWS services per the CLF-C02 exam guide. Use these as the
    // controlled vocabulary when tagging `Question.services`. Verify against
    // the latest published guide when AWS updates the exam.
    services: [
      'Amazon Athena',
      'Amazon EMR',
      'AWS Glue',
      'Amazon Kinesis',
      'Amazon OpenSearch Service',
      'Amazon QuickSight',
      'Amazon Redshift',
      'Amazon EventBridge',
      'Amazon Simple Notification Service (Amazon SNS)',
      'Amazon Simple Queue Service (Amazon SQS)',
      'AWS Step Functions',
      'Amazon Connect',
      'Amazon Simple Email Service (Amazon SES)',
      'AWS Budgets',
      'AWS Cost and Usage Reports',
      'AWS Cost Explorer',
      'AWS Marketplace',
      'AWS Batch',
      'Amazon EC2',
      'AWS Elastic Beanstalk',
      'Amazon Lightsail',
      'AWS Outposts',
      'Amazon Elastic Container Registry (Amazon ECR)',
      'Amazon Elastic Container Service (Amazon ECS)',
      'Amazon Elastic Kubernetes Service (Amazon EKS)',
      'AWS Support',
      'Amazon Aurora',
      'Amazon DocumentDB',
      'Amazon DynamoDB',
      'Amazon ElastiCache',
      'Amazon Neptune',
      'Amazon RDS',
      'AWS CLI',
      'AWS CodeBuild',
      'AWS CodePipeline',
      'AWS X-Ray',
      'Amazon AppStream 2.0',
      'Amazon WorkSpaces',
      'Amazon WorkSpaces Secure Browser',
      'AWS Amplify',
      'AWS AppSync',
      'AWS IoT Core',
      'Amazon Comprehend',
      'Amazon Kendra',
      'Amazon Lex',
      'Amazon Polly',
      'Amazon Q',
      'Amazon Rekognition',
      'Amazon SageMaker AI',
      'Amazon Textract',
      'Amazon Transcribe',
      'Amazon Translate',
      'AWS Auto Scaling',
      'AWS CloudFormation',
      'AWS CloudTrail',
      'Amazon CloudWatch',
      'AWS Compute Optimizer',
      'AWS Config',
      'AWS Control Tower',
      'AWS Health Dashboard',
      'AWS License Manager',
      'AWS Management Console',
      'AWS Organizations',
      'AWS Service Catalog',
      'Service Quotas',
      'AWS Systems Manager',
      'AWS Trusted Advisor',
      'AWS Well-Architected Tool',
      'AWS Application Discovery Service',
      'AWS Application Migration Service',
      'AWS Database Migration Service (AWS DMS)',
      'Migration Evaluator',
      'AWS Migration Hub',
      'AWS Schema Conversion Tool (AWS SCT)',
      'AWS Snow Family',
      'Amazon API Gateway',
      'Amazon CloudFront',
      'AWS Direct Connect',
      'AWS Global Accelerator',
      'AWS PrivateLink',
      'Amazon Route 53',
      'AWS Transit Gateway',
      'Amazon VPC',
      'AWS VPN',
      'AWS Site-to-Site VPN',
      'AWS Client VPN',
      'AWS Artifact',
      'AWS Audit Manager',
      'AWS Certificate Manager (ACM)',
      'AWS CloudHSM',
      'Amazon Cognito',
      'Amazon Detective',
      'AWS Directory Service',
      'AWS Firewall Manager',
      'Amazon GuardDuty',
      'AWS Identity and Access Management (IAM)',
      'AWS IAM Identity Center',
      'Amazon Inspector',
      'AWS Key Management Service (AWS KMS)',
      'Amazon Macie',
      'AWS Resource Access Manager (AWS RAM)',
      'AWS Secrets Manager',
      'AWS Security Hub',
      'AWS Shield',
      'AWS WAF',
      'AWS Fargate',
      'AWS Lambda',
      'AWS Backup',
      'Amazon Elastic Block Store (Amazon EBS)',
      'Amazon Elastic File System (Amazon EFS)',
      'AWS Elastic Disaster Recovery',
      'Amazon FSx',
      'Amazon S3',
      'Amazon S3 Glacier',
      'AWS Storage Gateway',
    ],
  },
  'saa-c03': {
    code: 'saa-c03',
    provider: 'aws',
    level: 'associate',
    name: 'AWS Solutions Architect Associate',
    shortName: 'SAA-C03',
    examQuestionCount: 65,
    examTimeSeconds: 130 * 60,
    passingScore: 720,
    domains: [
      { id: 1, name: 'Design Secure Architectures', questionCount: 5, examProportion: 0.30 },
      { id: 2, name: 'Design Resilient Architectures', questionCount: 5, examProportion: 0.26 },
      { id: 3, name: 'Design High-Performing Architectures', questionCount: 5, examProportion: 0.24 },
      { id: 4, name: 'Design Cost-Optimized Architectures', questionCount: 5, examProportion: 0.20 },
    ],
    status: 'coming-soon',
    examGuideVersion: 'SAA-C03 (2024)',
  },
  'aif-c01': {
    code: 'aif-c01',
    provider: 'aws',
    level: 'foundational',
    name: 'AWS Certified AI Practitioner',
    shortName: 'AIF-C01',
    examQuestionCount: 65,
    examTimeSeconds: 90 * 60,
    passingScore: 700,
    domains: [
      { id: 1, name: 'Fundamentals of AI and ML', questionCount: 133, examProportion: 0.20, weight: 20, taskRange: '1.1-1.3', blurb: 'basic AI and machine-learning ideas and terms, real-world uses for AI, and the stages of the machine-learning lifecycle' },
      { id: 2, name: 'Fundamentals of Generative AI', questionCount: 80, examProportion: 0.24, weight: 24, taskRange: '2.1-2.3', blurb: 'how generative AI and foundation models work, which business problems they can and cannot solve, and the AWS services used to build generative AI applications' },
      { id: 3, name: 'Applications of Foundation Models', questionCount: 104, examProportion: 0.28, weight: 28, taskRange: '3.1-3.4', blurb: 'how to design applications that use foundation models, prompt engineering, training and fine-tuning, and how to measure model performance' },
      { id: 4, name: 'Guidelines for Responsible AI', questionCount: 54, examProportion: 0.14, weight: 14, taskRange: '4.1-4.2', blurb: 'how to build responsible AI systems and why transparent, explainable models earn user trust' },
      { id: 5, name: 'Security, Compliance, and Governance', questionCount: 48, examProportion: 0.14, weight: 14, taskRange: '5.1-5.2', blurb: 'how to secure AI systems and the governance, compliance, and regulation rules that apply to AI and machine learning on AWS' },
    ],
    footerLabel: 'AI Practitioner',
    status: 'active',
    // AWS AIF-C01 exam guide version 1.1, published April 30 2026 (verified
    // against the official PDF change-history). (R17.5)
    examGuideVersion: 'AIF-C01 (1.1, April 2026)',
    examGuideUrl: 'https://docs.aws.amazon.com/aws-certification/latest/ai-practitioner-01/ai-practitioner-01.html',
    examFormat: {
      questionCount: 65,
      timeMinutes: 90,
      passingScore: 700,
      scoringScale: '100-1000',
      // Real AIF-C01 exam (guide v1.1, April 2026) uses these four response
      // formats. The official exam guide lists NO case-study format — do not
      // re-add it (verified against the AIF-C01 guide question-types section).
      // The practice bank now offers all four (ordering + matching shipped
      // 2026-06-13), so `practiceQuestionTypes` is omitted to claim full parity.
      questionTypes: ['multiple choice', 'multiple response', 'ordering', 'matching'],
    },
    // Task statements verbatim from the AWS AIF-C01 exam guide (v1.1, April 2026).
    // Verify against the latest official PDF when AWS updates the guide.
    taskStatements: [
      { id: '1.1', domainId: 1, name: 'Explain basic AI concepts and terminologies' },
      { id: '1.2', domainId: 1, name: 'Identify practical use cases for AI' },
      { id: '1.3', domainId: 1, name: 'Describe the ML development lifecycle' },
      { id: '2.1', domainId: 2, name: 'Explain the basic concepts of generative AI' },
      { id: '2.2', domainId: 2, name: 'Understand the capabilities and limitations of generative AI for solving business problems' },
      { id: '2.3', domainId: 2, name: 'Describe AWS infrastructure and technologies for building generative AI applications' },
      { id: '3.1', domainId: 3, name: 'Describe design considerations for applications that use foundation models' },
      { id: '3.2', domainId: 3, name: 'Choose effective prompt engineering techniques' },
      { id: '3.3', domainId: 3, name: 'Describe the training and fine-tuning process for foundation models' },
      { id: '3.4', domainId: 3, name: 'Describe methods to evaluate foundation model performance' },
      { id: '4.1', domainId: 4, name: 'Explain the development of AI systems that are responsible' },
      { id: '4.2', domainId: 4, name: 'Recognize the importance of transparent and explainable models' },
      { id: '5.1', domainId: 5, name: 'Explain methods to secure AI systems' },
      { id: '5.2', domainId: 5, name: 'Recognize governance and compliance regulations for AI systems' },
    ],
    // In-scope AWS services per the AIF-C01 exam guide. Use these as the
    // controlled vocabulary when tagging `Question.services`. Verify against
    // the latest published guide when AWS updates the exam.
    services: [
      'Amazon Bedrock',
      'Amazon SageMaker AI',
      'Amazon SageMaker JumpStart',
      'Amazon SageMaker Clarify',
      'Amazon SageMaker Model Cards',
      'Amazon SageMaker Model Monitor',
      'Amazon SageMaker Pipelines',
      'Amazon SageMaker Canvas',
      'Amazon SageMaker Autopilot',
      'Amazon SageMaker Data Wrangler',
      'Amazon SageMaker Feature Store',
      'Amazon SageMaker Ground Truth',
      'Amazon SageMaker Hyperpod',
      'Amazon SageMaker Model Registry',
      'Amazon Augmented AI (Amazon A2I)',
      'Amazon Q Business',
      'Amazon Q Developer',
      'Amazon Comprehend',
      'Amazon Comprehend Medical',
      'Amazon Rekognition',
      'Amazon Textract',
      'Amazon Polly',
      'Amazon Transcribe',
      'Amazon Translate',
      'Amazon Lex',
      'Amazon Personalize',
      'Amazon Kendra',
      'Amazon OpenSearch Service',
      'Amazon Athena',
      'Amazon S3',
      'Amazon EC2',
      'Amazon Elastic Kubernetes Service (Amazon EKS)',
      'Amazon CloudFront',
      'AWS Lambda',
      'AWS Batch',
      'AWS Glue',
      'AWS Lake Formation',
      'AWS IAM',
      'AWS KMS',
      'AWS CloudTrail',
      'Amazon CloudWatch',
      'AWS PrivateLink',
      'Amazon Macie',
      'Amazon Inspector',
      'Amazon VPC',
      'AWS Config',
      'AWS Audit Manager',
      'AWS Trusted Advisor',
      'AWS DeepRacer',
      // Reconciled to the AIF-C01 v1.1 (April 2026) exam-guide In-Scope AWS Services
      // list on 2026-06-15: the question bank already uses these current names
      // (e.g. "Amazon Quick", "Amazon Q", Kiro, Strands Agents, AWS Transform,
      // Amazon Bedrock AgentCore, Amazon Nova), but the vocab lagged the guide.
      'Amazon Quick',
      'Amazon Redshift',
      'Amazon RDS',
      'Amazon Aurora',
      'Amazon DocumentDB (with MongoDB compatibility)',
      'Amazon DynamoDB',
      'Amazon ElastiCache',
      'Amazon Neptune',
      'Amazon EMR',
      'AWS Data Exchange',
      'AWS Glue DataBrew',
      'Amazon Elastic Container Service (Amazon ECS)',
      'AWS Budgets',
      'AWS Cost Explorer',
      'Amazon Q',
      'Kiro',
      'Strands Agents',
      'AWS Transform',
      'Amazon Bedrock AgentCore',
      'Amazon Bedrock Knowledge Bases',
      'Amazon Nova',
      'Amazon SageMaker Ground Truth Plus',
      'AWS HealthScribe',
      'AWS Well-Architected Tool',
      'AWS Artifact',
      'AWS Secrets Manager',
      'Amazon S3 Glacier',
      // Real Bedrock features + service names the bank also tags (the guide objectives
      // reference Guardrails / Model Evaluation / Bedrock Agents; IAM and KMS long forms;
      // Fraud Detector + EventBridge appear as distractors).
      'Amazon Bedrock Guardrails',
      'Amazon Bedrock Model Evaluation',
      'Agents for Amazon Bedrock',
      'AWS Identity and Access Management (IAM)',
      'AWS Key Management Service (AWS KMS)',
      'Amazon Fraud Detector',
      'Amazon EventBridge',
    ],
  },
  'az-900': {
    code: 'az-900',
    provider: 'azure',
    level: 'foundational',
    name: 'Microsoft Azure Fundamentals',
    shortName: 'AZ-900',
    // Mock of 36 questions in 45 minutes, 10/14/12 per domain. The
    // proportions round to exactly those targets (36 x 0.2778 = 10, 36 x 0.3889
    // = 14, rest 12). Microsoft publishes no question count (see examFormat).
    examQuestionCount: 36,
    examTimeSeconds: 45 * 60,
    passingScore: 700,
    // Short skill-area names so the page URLs and headings carry the keyword
    // (/azure/az-900/cloud-concepts). Microsoft's own full names are the
    // "Describe ..." forms in its study guide; the pages print them once.
    domains: [
      { id: 1, name: 'Cloud Concepts', questionCount: 97, examProportion: 0.2778, weightRange: '25 to 30%', taskRange: '1.1-1.3', blurb: 'cloud computing, the benefits of using cloud services, and cloud service types' },
      { id: 2, name: 'Architecture and Services', questionCount: 225, examProportion: 0.3889, weightRange: '35 to 40%', taskRange: '2.1-2.4', blurb: 'the core architectural components of Azure, its compute, networking and storage services, and identity, access and security' },
      { id: 3, name: 'Management and Governance', questionCount: 132, examProportion: 0.3333, weightRange: '30 to 35%', taskRange: '3.1-3.4', blurb: 'cost management, governance and compliance, tools for managing and deploying Azure resources, and monitoring' },
    ],
    status: 'active',
    saveAttempts: false,
    partialCredit: true,
    incompleteWarning: true,
    scoreIsBenchmark: true,
    footerLabel: 'Azure Fundamentals',
    vendorScale: '1 to 1,000',
    yesnoRows: 3,
    learnUrlRequired: true,
    // Format targets for the mock: single 53%, choose two
    // 15%, yes/no series 12%, dropdown 10%, matching 10%.
    formatTargets: { single: 0.53, multi: 0.15, yesno: 0.12, dropdown: 0.10, matching: 0.10 },
    examGuideVersion: 'AZ-900 (July 2026)',
    examGuideUrl: 'https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-900',
    // Read on learn.microsoft.com on 21 Dec 2026. "What to expect on your
    // Microsoft Fundamentals exam": "Most exams have between 35-50 questions.
    // The number of questions can vary between exam attempts". Exam duration
    // page: "we don't identify specific exam formats or question types before
    // the exam", followed by sample videos of the types named here.
    examFormat: {
      questionCountNote: 'Varies. Most Fundamentals exams: 35 to 50 questions',
      questionTypesNote: 'Not listed in advance. Samples show multiple choice, drag and drop, hot area',
      timeMinutes: 45,
      passingScore: 700,
      scoringScale: '1-1000',
      practiceQuestionTypes: ['multiple choice', 'multiple response', 'yes/no', 'dropdown', 'matching'],
    },
    // Objectives verbatim from the Microsoft AZ-900 study guide (skills
    // measured as of July 20, 2026).
    taskStatements: [
      { id: '1.1', domainId: 1, name: 'Describe cloud computing' },
      { id: '1.2', domainId: 1, name: 'Describe the benefits of using cloud services' },
      { id: '1.3', domainId: 1, name: 'Describe cloud service types' },
      { id: '2.1', domainId: 2, name: 'Describe the core architectural components of Azure' },
      { id: '2.2', domainId: 2, name: 'Describe Azure compute and networking services' },
      { id: '2.3', domainId: 2, name: 'Describe Azure storage services' },
      { id: '2.4', domainId: 2, name: 'Describe Azure identity, access, and security' },
      { id: '3.1', domainId: 3, name: 'Describe cost management in Azure' },
      { id: '3.2', domainId: 3, name: 'Describe features and tools in Azure for governance and compliance' },
      { id: '3.3', domainId: 3, name: 'Describe features and tools for managing and deploying Azure resources' },
      { id: '3.4', domainId: 3, name: 'Describe monitoring tools in Azure' },
    ],
    // In-scope Azure services (AZ-900 lane SERVICES.json), with 'Microsoft
    // Marketplace' as the name and 'Azure Marketplace' as its alias.
    services: [
      'Azure Arc',
      'Azure VMware Solution',
      'Azure Reservations',
      'Azure savings plan for compute',
      'Azure Spot Virtual Machines',
      'Azure Virtual Machines',
      'Azure Virtual Machine Scale Sets',
      'Availability sets',
      'Azure Virtual Desktop',
      'Azure Container Instances',
      'Azure Container Apps',
      'Azure Kubernetes Service',
      'Azure Functions',
      'Azure App Service',
      'Azure Virtual Network',
      'Azure DNS',
      'Azure VPN Gateway',
      'Azure ExpressRoute',
      'Azure Storage',
      'Azure Blob Storage',
      'Azure Files',
      'Azure Queue Storage',
      'Azure Table Storage',
      'Azure Disk Storage',
      'AzCopy',
      'Azure Storage Explorer',
      'Azure File Sync',
      'Azure Migrate',
      'Azure Data Box',
      'Microsoft Entra ID',
      'Microsoft Entra Domain Services',
      'Microsoft Entra Connect',
      'Microsoft Entra multifactor authentication',
      'Microsoft Entra Conditional Access',
      'Microsoft Entra External ID',
      'Windows Hello for Business',
      'Microsoft Authenticator',
      'Azure role-based access control',
      'Microsoft Defender for Cloud',
      'Azure Key Vault',
      'Azure pricing calculator',
      'Microsoft Cost Management',
      'Microsoft Marketplace',
      'Microsoft Purview',
      'Azure Policy',
      'Resource locks',
      'Microsoft Service Trust Portal',
      'Azure portal',
      'Azure Cloud Shell',
      'Azure CLI',
      'Azure PowerShell',
      'Azure Copilot',
      'Azure Resource Manager',
      'ARM templates',
      'Bicep',
      'Azure Advisor',
      'Azure Service Health',
      'Azure Status',
      'Azure Resource Health',
      'Azure Monitor',
      'Log Analytics',
      'Azure Monitor alerts',
      'Application Insights',
      'Azure DDoS Protection',
      'Network security groups',
    ],
  },
}

/**
 * Facts about a cloud company, one entry per company in providers.json. That
 * file reaches the browser, so it stays small. `vendorName` to `disclaimer`
 * are required for a company that has an exam (certifications.test.ts checks it).
 */
export interface ProviderInfo {
  code: CertProvider
  /** Short name: cert switcher, score note. */
  label: string
  /** Accessible name of the logo link. */
  tagline: string
  /** Name in the footer sentence and the terms. */
  footerName: string
  vendorName: string
  vendorUrl?: string
  /** What the vendor calls the parts of an exam: "domain", "skill area". */
  partName: string
  /** The same in "Practice AZ-900 by ..." and "question sets for every ...": "exam domain", "skill area". */
  partInFull: string
  /** The vendor's own names for the exam levels; ours when absent. */
  levels?: Partial<Record<CertLevel, string>>
  guideNoun: string
  guideName: string
  docsName?: string
  /** Hosts a question's learnUrl may point to. */
  learnUrlHosts?: string[]
  disclaimer: string
  /** Product names with a dot that the question check lets through. */
  dottedNames?: string[]
  /** The one company the home page speaks for. */
  home?: boolean
}

const PROVIDER_ORDER = Object.keys(providers) as CertProvider[]

export const PROVIDERS = Object.fromEntries(
  PROVIDER_ORDER.map(code => [code, { footerName: providers[code].label, ...providers[code], code }]),
) as Record<CertProvider, ProviderInfo>

/** The company the home page, its counts and `/aws` speak for. */
export const HOME_PROVIDER = PROVIDER_ORDER.find(code => PROVIDERS[code].home)!

/** The company of an exam. */
export function providerOf(cert: Pick<Certification, 'provider'>): ProviderInfo {
  return PROVIDERS[cert.provider]
}

/** The part word with a capital first letter: "Domain", "Skill area". */
export function partTitle(cert: Pick<Certification, 'provider'>): string {
  const { partName } = providerOf(cert)
  return partName.charAt(0).toUpperCase() + partName.slice(1)
}

/**
 * Whether the vendor publishes how many questions the real exam has. Only then
 * may a page call our mock "full" or "the real exam format".
 */
export function hasPublishedLength(cert: Pick<Certification, 'examFormat'>): boolean {
  return cert.examFormat?.questionCount !== undefined
}

/** Weight of a part as every page prints it: the vendor's range, else our percent. */
export function getDomainWeightLabel(domain: Pick<CertDomain, 'weightRange' | 'examProportion'>): string {
  return domain.weightRange ?? `${Math.round(domain.examProportion * 100)}%`
}

/**
 * Resolve a provider segment (any string) to its `ProviderInfo`, or null when
 * the segment is not a known provider. Use this when the input is a raw URL
 * param. Use `PROVIDERS[code]` directly when you already have a typed
 * `CertProvider` value.
 */
export function getProviderInfo(provider: string | undefined): ProviderInfo | null {
  if (!provider) return null
  return PROVIDERS[provider as CertProvider] ?? null
}

/**
 * Display label for a provider. Falls back to upper-casing the raw segment so
 * unknown providers (e.g. on a bogus URL caught earlier in the pipeline) read
 * sensibly while the NotFound guard fires.
 */
export function getProviderLabel(provider: string): string {
  return PROVIDERS[provider as CertProvider]?.label ?? provider.toUpperCase()
}

/** Human-readable display labels for cert levels. Single source of truth. */
export const LEVEL_DISPLAY: Record<string, string> = {
  foundational: 'Foundational',
  associate: 'Associate',
  professional: 'Professional',
  specialty: 'Specialty',
}

/** Name of a level, in the words of the company when it has its own. */
export function getLevelLabel(level: string, provider?: CertProvider): string {
  const own = provider && PROVIDERS[provider].levels?.[level as CertLevel]
  return own ?? LEVEL_DISPLAY[level] ?? level
}

export const DEFAULT_CERT_ID = 'clf-c02'

/**
 * Derive a URL-safe slug from a certification domain name. (R6.2)
 * Rule: lowercase, replace `&` with `and`, replace any run of
 * non-alphanumeric characters with a single hyphen, trim leading/trailing
 * hyphens. E.g. "Security & Compliance" -> "security-and-compliance".
 */
export function getCertDomainSlug(cert: Certification, domainId: number): string {
  const domain = cert.domains.find(d => d.id === domainId)
  if (!domain) return ''
  return domain.name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * All listed certifications as an array. Leaves out `status: 'local'` certs,
 * so every list, count, switcher and build output stays as it was; look a
 * local cert up with `CERTIFICATIONS[code]` or `getCertByPath`.
 */
export const CERTIFICATION_LIST = Object.values(CERTIFICATIONS).filter(c => c.status !== 'local')

/**
 * Cert codes whose question bank is currently under manual re-review against
 * the official exam guide. These stay `status: 'active'` (the UI keeps working
 * for direct visitors) but are `noindex`ed at render time and excluded from
 * the sitemap + llms.txt.
 *
 * EMPTY at squash: AIF-C01 ships GA and indexable on day one (R2.9). Add a
 * cert code here ONLY if a future bank ships unverified.
 *
 * SYNC: a mirror of this set lives in `scripts/generate-seo-assets.mjs`
 * (`CERTS_UNDER_REVIEW`) because that build script cannot import this TS
 * module. Keep the two in lockstep.
 */
export const CERTS_UNDER_REVIEW = new Set<string>([])

/**
 * Whether a cert is public: `status: 'active'`, listed and indexed. The one
 * switch for AZ-900 is its `status` literal ('local' hidden, 'active' live);
 * every piece of shared text that names it (footer, terms, the no-script
 * directory, the generic FAQ answer) reads this. `registry` is only for tests.
 */
export function isCertPublic(
  code: string,
  registry: Record<string, Certification> = CERTIFICATIONS,
): boolean {
  return registry[code]?.status === 'active'
}

/**
 * Whether attempts of a cert are saved to an account, and so whether the
 * sign-in nudges show. A `local` cert never saves; a live cert saves unless it
 * sets `saveAttempts: false` (AZ-900 at launch).
 */
export function savesAttempts(cert: Pick<Certification, 'status' | 'saveAttempts'>): boolean {
  return cert.status !== 'local' && cert.saveAttempts !== false
}

/**
 * Whether a Cert_Landing / its Domain_Landings should be `noindex`ed: true for
 * coming-soon certs and for any active cert still under review. Single source
 * of truth for the robots decision on the cert + domain page templates (so a
 * future under-review cert auto-noindexes from the page side, not just the
 * sitemap). (R2.9, R6.17)
 */
export function isCertNoindex(cert: Certification): boolean {
  return cert.status !== 'active' || CERTS_UNDER_REVIEW.has(cert.code)
}

/**
 * `getStaticPaths` source of every exam route, `/<provider>/<cert>` and below:
 * one path per exam that can be played, `active` (live) or `local` (hidden,
 * direct URL only). It reads the registry itself, because a local cert is left
 * out of `CERTIFICATION_LIST`, so a path never disappears when an exam goes
 * live. The exam page passes `comingSoon` to also print a coming-soon landing.
 * `registry` is only for tests.
 */
export function getExamStaticPaths(
  { comingSoon = false }: { comingSoon?: boolean } = {},
  registry: Record<string, Certification> = CERTIFICATIONS,
): {
  params: { provider: CertProvider; cert: string }
  props: { cert: Certification }
}[] {
  return Object.values(registry)
    .filter(c => comingSoon || c.status !== 'coming-soon')
    .map(cert => ({
      params: { provider: cert.provider, cert: cert.code },
      props: { cert },
    }))
}

/**
 * Get domain names for a certification, keyed by domain ID.
 * Drop-in replacement for the old DOMAINS constant.
 */
export function getCertDomains(certCode: string): Record<number, string> {
  const cert = CERTIFICATIONS[certCode]
  if (!cert) return {}
  return Object.fromEntries(cert.domains.map(d => [d.id, d.name]))
}

/**
 * Get domain question counts for a certification, keyed by domain ID.
 * Drop-in replacement for DOMAIN_QUESTION_COUNTS.
 */
export function getCertDomainCounts(certCode: string): Record<number, number> {
  const cert = CERTIFICATIONS[certCode]
  if (!cert) return {}
  return Object.fromEntries(cert.domains.map(d => [d.id, d.questionCount]))
}

/**
 * Get total question count across all domains.
 */
export function getCertTotalQuestions(certCode: string): number {
  const cert = CERTIFICATIONS[certCode]
  if (!cert) return 0
  return cert.domains.reduce((sum, d) => sum + d.questionCount, 0)
}

/**
 * Sum of question counts across every active certification, or across the
 * active certs of one `provider`. Used for the platform-wide "X+ questions"
 * count in marketing copy. Reads the registry at call time so adding a new
 * active cert updates the number with zero copy changes.
 *
 * Copy that speaks for AWS only (the home title, hero and head, the default
 * SEO description) passes `'aws'`, so a second public provider never moves it.
 * `certs` is only for tests.
 */
export function getActiveTotalQuestions(
  provider?: CertProvider,
  certs: readonly Certification[] = CERTIFICATION_LIST,
): number {
  return certs
    .filter(c => c.status === 'active' && (!provider || c.provider === provider))
    .reduce((sum, c) => sum + c.domains.reduce((s, d) => s + d.questionCount, 0), 0)
}

/**
 * Active certs in listing order (`getSortedCerts`), optionally of one provider.
 * The home tile row reads every public cert; the AWS-only head data of the home
 * page reads `getPublicCerts('aws')`.
 */
export function getPublicCerts(provider?: CertProvider): Certification[] {
  return getSortedCerts(provider).filter(c => c.status === 'active')
}

/**
 * Providers that have a real hub page at `/<provider>` with content of its own.
 * None today: `/aws` is a 301 to `/`, and `/` lists every public exam. A second
 * provider going public (AZ-900) therefore adds no hub route, no provider crumb
 * on AWS exam pages and no hub line in the sitemap or llms.txt. Add a provider
 * here, and in `scripts/lib/provider-hubs.mjs`, only when its hub page exists.
 */
export const PROVIDER_HUB_PAGES: ReadonlySet<CertProvider> = new Set<CertProvider>()

/** The provider crumb (`Home > AWS > ...`) for a cert page, or null when that provider has no hub page. */
export function providerCrumb(
  provider: CertProvider,
  hubs: ReadonlySet<CertProvider> = PROVIDER_HUB_PAGES,
): { label: string; to: string } | null {
  if (!hubs.has(provider)) return null
  return { label: getProviderLabel(provider), to: `/${provider}` }
}

/**
 * Distinct list of providers that currently have at least one `status: 'active'`
 * cert. Single source of truth for "do we have multiple providers shipped?"
 * decisions used by the cert switcher (drop provider headers when only one),
 * breadcrumbs (skip the provider node when only one), `/aws` redirects (when
 * the provider hub is the same as the platform home), and the sitemap (drop
 * `/aws` from the index when single-provider).
 *
 * Order matches the `PROVIDER_ORDER` used by `getSortedCerts` so callers that
 * iterate get the canonical order without re-sorting.
 */
export function getActiveProviders(): CertProvider[] {
  const seen = new Set<CertProvider>()
  for (const cert of CERTIFICATION_LIST) {
    if (cert.status === 'active') seen.add(cert.provider)
  }
  return PROVIDER_ORDER.filter(p => seen.has(p))
}

/**
 * Resolve a `(provider, certCode)` URL pair to a `Certification`, or null when
 * the path does not point at a known cert. Used by route guards so
 * `/<provider>/<cert-code>` 404s on unknown combinations instead of crashing.
 */
export function getCertByPath(
  provider: string | undefined,
  certCode: string | undefined,
): Certification | null {
  if (!provider || !certCode) return null
  const cert = CERTIFICATIONS[certCode]
  if (!cert) return null
  if (cert.provider !== provider) return null
  return cert
}

/**
 * Resolve a provider segment (e.g. `'aws'`) to the list of certs for that
 * provider, or null when the provider is unknown. Used by the provider landing
 * page (`/<provider>`) and the cert switcher's grouped menu.
 *
 * Returns `[]` (NOT null) when the provider is a known `CertProvider` value
 * but has no certs registered yet (e.g. `'azure'` today). The provider
 * landing page treats both null and empty as 404 so the URL does not render
 * an empty hub; the cert switcher uses the empty array to skip groups with
 * no entries. Tests at `certifications.test.ts:80` lock this behaviour.
 */
export function getCertsByProvider(provider: string | undefined): Certification[] | null {
  if (!provider) return null
  if (!getProviderInfo(provider)) return null
  return CERTIFICATION_LIST.filter(c => c.provider === provider)
}

const LEVEL_ORDER: Record<CertLevel, number> = {
  foundational: 0,
  associate: 1,
  professional: 2,
  specialty: 3,
}

/**
 * Sorted certification list. Status first (active before coming-soon), then
 * provider (the order of providers.json), then level (foundational up through
 * specialty), then alphabetical by name. Optional `provider` filter narrows
 * the result to a single provider for provider-landing usage.
 */
export function getSortedCerts(provider?: CertProvider): Certification[] {
  const source = provider
    ? CERTIFICATION_LIST.filter(c => c.provider === provider)
    : CERTIFICATION_LIST
  return [...source].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1
    if (a.provider !== b.provider) return PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider)
    if (a.level !== b.level) return LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]
    return a.name.localeCompare(b.name)
  })
}
