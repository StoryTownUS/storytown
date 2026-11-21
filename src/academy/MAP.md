# Academy map

LessonView uses content/lessons.ts; labs use local pure helpers. ProgressProvider shares browser notebook state.

- `AblationLab.tsx` — FactorialLab and QualityCostLab controls for hypothetical comparisons.
- `AgentLoop.tsx` — Inspectable deterministic agent-loop component.
- `AttentionLab.tsx` — One attention-row controls and masked weight display.
- `Dashboard.tsx` — Curriculum dashboard and progress/backup interface.
- `DomainLab.tsx` — One-AD topology and domain permission demonstrations.
- `EvaluationLab.tsx` — Harness, paired evaluation and contrast-pair demonstrations.
- `LessonAudio.tsx` — Narration controls and existing provider/browser speech integration.
- `LessonView.tsx` — Lesson rendering, lab placement, downloads, exercises and notebook.
- `MechanismLab.tsx` — Context, memory and parameter mechanism demonstrations.
- `NeuronLab.tsx` — Manual weighted-sum and activation calculator.
- `ProgressProvider.tsx` — Browser progress state shared by dashboard and lessons.
- `RAGLab.tsx` — Retrieval pipeline, vectors and memory retrieval controls.
- `RepresentationLab.tsx` — Blocking translation and feature-similarity controls.
- `RevisionLab.tsx` — Evidence, grouping and memory revision demonstrations.
- `StatisticsLab.tsx` — Paired statistics and multiple-testing demonstrations.
- `ToolCallLab.tsx` — Structured tool-call validation exercise.
- `TrainingLab.tsx` — Analytic one-weight SGD and supplied epoch-run controls.
- `TransferLab.tsx` — Continual-learning matrix and transfer-boundary examples.
- `ablation-lab.test.ts` — Regression checks for ablation-lab.
- `ablation-lab.ts` — factorialSummary and strict qualityCostFrontier calculations.
- `attention-lab.ts` — attentionRow with hand-assigned keys/values and causal masking.
- `domain-lab.test.ts` — Regression checks for domain-lab.
- `domain-lab.ts` — Domain permission scenario calculations.
- `eval-lab.test.ts` — Regression checks for eval-lab.
- `eval-lab.ts` — Toy evaluation harness and paired-score calculations.
- `lecture-imports.test.ts` — Regression checks for lecture-imports.
- `narration-text.test.ts` — Regression checks for narration-text.
- `narration-text.ts` — narrationText cleaning and complete narrationChunks splitting.
- `neural-labs.test.ts` — Regression checks for neural-labs.
- `neuron-lab.ts` — neuronOutput for three inputs, weights and bias.
- `progress.test.ts` — Regression checks for progress.
- `progress.ts` — Progress validation, portable backups and text download.
- `rag-math.test.ts` — Regression checks for rag-math.
- `rag-math.ts` — Vector calculations and retrieval demonstration data.
- `representation-lab.test.ts` — Regression checks for representation-lab.
- `representation-lab.ts` — Feature metrics and 2D blocking transforms.
- `revision-lab.test.ts` — Regression checks for revision-lab.
- `revision-lab.ts` — Evidence grouping and revision demonstration state.
- `statistics-lab.test.ts` — Regression checks for statistics-lab.
- `statistics-lab.ts` — Paired summaries, uncertainty and testing-probability helpers.
- `training-lab.ts` — scalarStep and trainEpochs analytic gradient calculations.
- `transfer-lab.test.ts` — Regression checks for transfer-lab.
- `transfer-lab.ts` — Retention, transfer and goal-choice lookup helpers.
- `content/` — Canonical curriculum, source imports and authored lesson registry.

## Traps
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- No lab trains a hosted model or modifies project state. Scalar training changes only local numeric state.
- A draft import is not publication; planned lessons contain no invented source.
- Do not ship isolated harness adapters, package files or qa/ checks.
