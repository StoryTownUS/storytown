export type Reference = {
  title: string;
  url: string;
  note: string;
  verified: string;
};
export type Exercise = {
  id: string;
  title: string;
  environment: "Browser" | "Local Python" | "External model / GPU";
  instructions: string;
  expected: string;
  troubleshooting: string;
  code?: string;
};
export type Question = {
  id: string;
  prompt: string;
  options: string[];
  answer: number;
  explanation: string;
};
export type Lesson = {
  source?: {
    filename: string;
    sha256: string;
    original_url: string;
    review_notes: string[];
  };
  listening_duration?: string;
  phase_id: number;
  module_id: string;
  title: string;
  status: "draft" | "planned";
  version: string;
  learning_objectives: string[];
  prerequisites: string[];
  estimated_duration: number | null;
  vocabulary: { term: string; definition: string }[];
  research_references: Reference[];
  software_requirements: { title: string; url: string; instructions: string }[];
  practical_exercises: Exercise[];
  comprehension_tests: Question[];
  sections: { id: string; title: string; markdown: string }[];
};
export const phases = [
  {
    title: "Agents and Orchestration",
    modules: [
      "Anatomy of an AI Agent",
      "Tool Use, Function Calling, and Structured State",
      "Agent Frameworks and Multi-Agent Systems",
      "Agent Architectures and Operational Reliability",
    ],
  },
  {
    title: "Memory and Continual Learning",
    modules: [
      "The Memory Taxonomy",
      "RAG, Embeddings, and Retrieval",
      "Abstraction, Consolidation, and Revision",
      "Continual Learning and Transfer",
    ],
  },
  {
    title: "Evaluation and Experimental Design",
    modules: [
      "Benchmarks and Evaluation Harnesses",
      "Baselines, Ablations, and Causal Attribution",
      "Statistics and Reproducibility",
      "Generalization, Transfer, and Representation",
    ],
  },
  {
    title: "Foundation Models, Training, and Fine-Tuning",
    modules: [
      "Neural Networks, Tensors, and Transformers",
      "Pretraining and Representation Learning",
      "Supervised Fine-Tuning, LoRA, and QLoRA",
      "Training Pipelines and Post-Training Systems",
    ],
  },
  {
    title: "Reinforcement Learning and Preference Learning",
    modules: [
      "Reinforcement Learning Fundamentals",
      "Human Feedback, Reward Modeling, RLHF, and RLAIF",
      "DPO and Direct Preference Optimization",
      "Learning from Consequences and Self-Improvement",
    ],
  },
  {
    title: "Inference-Time Reasoning and Planning",
    modules: [
      "Inference-Time Compute and Reasoning",
      "Search Algorithms and Tree Search",
      "Planning, World Models, and Simulation",
      "Adaptive Computation and Agent Self-Revision",
    ],
  },
  {
    title: "Multimodal Foundation Models",
    modules: [
      "Multimodal Representations",
      "Video, Time, and Motion",
      "Audio, Language, and Performance",
      "Multimodal Evaluation and Filmmaking Judgment",
    ],
  },
  {
    title: "Safety, Reliability, and Independent Research",
    modules: [
      "AI Safety and Adversarial Evaluation",
      "Interpretability and Behavioral Explanation",
      "Research Reproduction and Scientific Communication",
      "The Artificial Filmmaker Research Experiment",
    ],
  },
];
export const curriculum: Lesson[] = phases.flatMap((phase, p) =>
  phase.modules.map((title, m) => ({
    phase_id: p + 1,
    module_id: `${p + 1}.${m + 1}`,
    title,
    status: "planned",
    version: "0.1.0",
    learning_objectives: [],
    prerequisites: [],
    estimated_duration: null,
    vocabulary: [],
    research_references: [],
    software_requirements: [],
    practical_exercises: [],
    comprehension_tests: [],
    sections: [],
  })),
);
