import type { Lesson } from "./curriculum";
import { lesson23Sections } from "./lesson-2-3-sections";

export const lesson23: Lesson = {
  "phase_id": 2,
  "module_id": "2.3",
  "title": "Abstraction, Consolidation, and Revision",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 50,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 2.3 — complete message supplied 2026-10-29",
    "sha256": "defd5fb96ae4378b46ba1fee41d75f7d2ad8933ddf8ff084a9664904cd1fba02",
    "original_url": "/academy/lectures/2.3-supplied.txt",
    "review_notes": [
      "All supplied prose, Parts 1–17 and the final next-lesson question are preserved in order. Only code spacing/fences and invisible link artifacts are normalized. The archive is a normalized transcript, not a byte-for-byte chat export.",
      "Canonical sequence: module 2.3 is Phase 2 lesson 3 and lesson 7 of 32 overall. The supplied header says Lesson 3 of 32; the archive retains it for traceability. Reading, narration and text export share the same structured section source.",
      "Visuals, objectives, vocabulary, lab instructions and mechanism quiz choices are supplementary. The artistic comprehension exercise in Part 17 remains ungraded. The browser lab uses fixed fictional cases and prewritten hypotheses; it does not infer, train or prove artistic improvement.",
      "Grouping by a dramatic-goal label is not abstraction or consolidation by itself. The supplied Python groups every record, regardless of its approved field. The lab labels its optional approval filter as an addition and validates its constrained JSON input. No submitted code is evaluated.",
      "Scope and evidence links do not establish truth or applicability. Self-reported 0.65 confidence is illustrative, not calibrated probability. The version-history example's active label denotes an operational record, not proof that the principle works.",
      "Preserve the difference between a new authorized instruction superseding an older one, different contexts, and unresolved conflict in the same scope. A proposed revision should not silently replace observations, authorize a creative action or become a proven policy.",
      "The original episode_019 and episode_031 examples concern music and dialogue; their relationship to camera movement is a cross-domain hypothesis requiring evidence, not direct validation of a camera rule.",
      "External-memory revision can support system-level adaptation without weight updates. Test held-out scenes without evaluation leakage; control information, prompts, model/tool versions and computational budgets. No results or improvements are claimed by this lesson."
    ]
  },
  "learning_objectives": [
    "Distinguish an episode, an interpretation and a provisional abstraction.",
    "Explain how consolidation differs from summarization and simple grouping.",
    "Detect overgeneralization and preserve project, scene and intention scope.",
    "Distinguish supersession, contextual difference and genuine conflict.",
    "Design evidence-linked revisions and held-out tests without assuming model weights changed."
  ],
  "prerequisites": [
    "Lesson 2.2 — RAG, Embeddings, and Retrieval",
    "No installation or API key needed for browser laboratories"
  ],
  "vocabulary": [
    {
      "term": "Abstraction",
      "definition": "A potentially reusable relationship inferred from particular experiences; a candidate principle must be scoped and tested."
    },
    {
      "term": "Consolidation",
      "definition": "Organizing and integrating experience into reusable memory structures while preserving useful evidence, exceptions and revision paths."
    },
    {
      "term": "Revision",
      "definition": "Changing or abandoning a conclusion in light of evidence, with an inspectable history."
    },
    {
      "term": "Scope",
      "definition": "The circumstances in which a claim might apply, such as a project, scene, character or dramatic intention."
    },
    {
      "term": "Overgeneralization",
      "definition": "Applying a pattern more broadly than its evidence supports."
    },
    {
      "term": "Supersession",
      "definition": "An authorized new decision replaces an older decision within the same scope; the older event remains in history."
    },
    {
      "term": "Contextual difference",
      "definition": "Different choices made under different circumstances, which need not conflict."
    },
    {
      "term": "Genuine conflict",
      "definition": "Incompatible claims about the same circumstances without a resolved authority or precedence."
    },
    {
      "term": "Provenance",
      "definition": "Links from an interpretation or hypothesis back to its source episodes, versions and decisions."
    },
    {
      "term": "System-level adaptation",
      "definition": "Changed behavior produced by the overall system, including external memory or orchestration; mechanism and transfer must be evaluated."
    },
    {
      "term": "Catastrophic forgetting",
      "definition": "Loss of previously useful model performance while learning new tasks; distinct from distorted use of preserved external records."
    },
    {
      "term": "Held-out evaluation",
      "definition": "Testing on scenarios excluded from the experiences used to build or revise the hypothesis."
    }
  ],
  "research_references": [
    {
      "title": "Continual Lifelong Learning with Neural Networks: A Review — Parisi et al. (2019)",
      "url": "https://arxiv.org/abs/1802.07569",
      "verified": "2026-10-29",
      "note": "Overview of neural continual learning and forgetting. The external-memory lab is an analogy and design exercise, not a reproduction of neural consolidation."
    },
    {
      "title": "Generative Agents: Interactive Simulacra of Human Behavior — Park et al. (2023)",
      "url": "https://arxiv.org/abs/2304.03442",
      "verified": "2026-10-29",
      "note": "Inspect how experiences, reflections, retrieval and planning are represented. Simulated behavior does not establish artistic judgment or general transfer."
    },
    {
      "title": "Reflexion: Language Agents with Verbal Reinforcement Learning — Shinn et al. (2023)",
      "url": "https://arxiv.org/abs/2303.11366",
      "verified": "2026-10-29",
      "note": "Uses linguistic feedback and an episodic memory buffer rather than weight updates for subsequent attempts. Do not equate verbal reflection with conventional parameter-updating reinforcement learning."
    }
  ],
  "software_requirements": [
    {
      "title": "Python 3 tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional local exercise. Check python3 --version (Windows: py --version). Save the code as group_episodes.py and run python3 group_episodes.py (Windows: py group_episodes.py). No packages, API access or GPU required."
    }
  ],
  "practical_exercises": [
    {
      "id": "evidence-levels",
      "title": "Follow the evidence to the hypothesis",
      "environment": "Browser",
      "instructions": "Use the three-level diagram in Part 3. Identify the approved event, the explanation and the inferred principle. In your notebook, write what evidence could challenge each claim.",
      "expected": "The verified event remains distinct from an explanation and a provisional generalization. A polished sentence is not proof.",
      "troubleshooting": "The figure is a teaching example, not a record of your private StoryTown projects."
    },
    {
      "id": "grouping-lab",
      "title": "Edit episodes and regroup them",
      "environment": "Browser",
      "instructions": "Use the Part 9 JSON lab. Move E3 into preserve_ambiguity while preserving its project and choice. Then change E2 approved to false and compare the default grouping with the explicitly added approval filter.",
      "expected": "Grouping changes, but projects and choices remain visible. The original Python groups unapproved records too. No principle is generated.",
      "troubleshooting": "Use valid JSON: double quotes and true/false rather than Python True/False. Duplicate IDs or malformed fields produce visible errors. This is constrained data parsing, not code execution."
    },
    {
      "id": "revision-lab",
      "title": "Scope a hypothesis and inspect its revision history",
      "environment": "Browser",
      "instructions": "Use the Part 8 lab. Compare a different-film example, an explicitly revised scene decision and unresolved same-scope instructions. Classify each relationship. For nonconflicting cases, record the prewritten proposed revision and inspect both versions.",
      "expected": "The same-scope conflict requires clarification. Old evidence remains visible after a revision; the new version is still a hypothesis, not a demonstrated improvement.",
      "troubleshooting": "Changing cases resets this session-only example. Save your interpretation in the notebook if you want it retained. Scope matching alone never authorizes a camera choice."
    },
    {
      "id": "python-grouping",
      "title": "Run the supplied grouping code locally",
      "environment": "Local Python",
      "instructions": "Save this complete example as group_episodes.py and run it with Python 3. No installation beyond Python is needed. Then change E3's goal to preserve_ambiguity and rerun. Separately change approved to False and observe whether the original function excludes it.",
      "expected": "Initially two groups: preserve_ambiguity contains E1/E2, create_unease contains E3. Changing E3's goal puts all three in one group. Changing approved alone does not remove a record.",
      "troubleshooting": "Preserve indentation. The function does not generate hypotheses, check truth, persist memory or update weights. If Python is unavailable, use the browser lab.",
      "code": "episodes = [\n    {\n        \"id\": \"E1\",\n        \"project\": \"Drama_A\",\n        \"goal\": \"preserve_ambiguity\",\n        \"choice\": \"static_camera\",\n        \"approved\": True\n    },\n    {\n        \"id\": \"E2\",\n        \"project\": \"Drama_A\",\n        \"goal\": \"preserve_ambiguity\",\n        \"choice\": \"static_camera\",\n        \"approved\": True\n    },\n    {\n        \"id\": \"E3\",\n        \"project\": \"Thriller_B\",\n        \"goal\": \"create_unease\",\n        \"choice\": \"slow_push_in\",\n        \"approved\": True\n    }\n]\n\ndef group_by_goal(episodes):\n    groups = {}\n    for episode in episodes:\n        goal = episode[\"goal\"]\n        if goal not in groups:\n            groups[goal] = []\n        groups[goal].append(episode)\n    return groups\n\ngroups = group_by_goal(episodes)\n\nfor goal, examples in groups.items():\n    print(\"Goal:\", goal)\n    for example in examples:\n        print(\"  Choice:\", example[\"choice\"])"
    },
    {
      "id": "artistic-reflection",
      "title": "Answer the fourth-scene question as a filmmaker",
      "environment": "Browser",
      "instructions": "Use Part 17 and your notebook. Explain what the universal subtle-storytelling rule missed, preserve supporting and contrasting episodes, and propose a scoped candidate principle plus an unfamiliar scene that could test it.",
      "expected": "A reasoned distinction between preference, principle and dramatic intention. The artistic decision has no single graded answer.",
      "troubleshooting": "Do not replace one rigid rule with its opposite. Keep uncertainty and exceptions visible; exclude evaluation scenes from consolidation."
    }
  ],
  "comprehension_tests": [
    {
      "id": "hypothesis-status",
      "prompt": "A model writes a fluent general principle from three episodes. What status should it have?",
      "options": [
        "A proven universal rule.",
        "A scoped candidate hypothesis linked to supporting evidence."
      ],
      "answer": 1,
      "explanation": "A plausible abstraction remains provisional until supported and tested; its wording alone establishes neither truth nor transfer."
    },
    {
      "id": "context-vs-conflict",
      "prompt": "Two films intentionally use different camera styles. Are the instructions necessarily in conflict?",
      "options": [
        "No: project context may explain the difference.",
        "Yes: a filmmaker must use one permanent style."
      ],
      "answer": 0,
      "explanation": "Different contexts can justify different choices. Preserve project and dramatic-intention scope rather than collapsing them into one rule."
    },
    {
      "id": "revision-evidence",
      "prompt": "A new principle sounds better. What would support a claim of useful improvement?",
      "options": [
        "A higher self-reported confidence score.",
        "A shorter memory summary.",
        "Controlled held-out evaluation showing better decisions, with versions and evidence preserved."
      ],
      "answer": 2,
      "explanation": "Test outcomes under controlled conditions. Version history makes the mechanism inspectable but does not by itself prove improvement."
    }
  ],
  sections: lesson23Sections
};

