import type { Lesson } from "./curriculum";
import { lesson21Sections } from "./lesson-2-1-sections";

export const lesson21: Lesson = {
  "phase_id": 2,
  "module_id": "2.1",
  "title": "The Memory Taxonomy",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 40,
  "listening_duration": "20–25 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 2.1 — complete message supplied 2026-10-23",
    "sha256": "9aafffe997d5562c8e9b88bb48799d30ead1f00f362ad406852237ad9c098fe8",
    "original_url": "/academy/lectures/2.1-supplied.txt",
    "review_notes": [
"A supplementary deterministic interactive lab was added with this update. Its exercise completion is saved under this module ID. It makes no model calls and executes no submitted code.",
      "All supplied narrative sections, Parts 1–14, final takeaway and pre-2.2 question are preserved. The curriculum's canonical title is The Memory Taxonomy; the supplied title Memory Taxonomy names the same module (Phase 2, lesson 5 of 32). Only code formatting, invisible link artifacts and section presentation are normalized.",
      "The downloadable archive is a normalized transcript, not a byte-for-byte chat export. Reading, narration and lesson text export share the same section source. Objectives, vocabulary, exercise instructions and selectable quiz options are supplementary aids; the four answer explanations preserve the supplied answers. The final directing question is ungraded.",
      "The Python list stores records only in the current process. Restarting loses them. This example demonstrates exact scene-ID matching; it implements no durable database, vector search, semantic abstraction, consolidation, revision, model call or training. Browser activities are reading and notebook exercises only.",
      "Scientific clarification: persistence or storage can be part of system-level learning; weight changes are not a universal requirement for learning. The lesson asks for mechanism attribution rather than treating all external-memory adaptation as non-learning.",
      "Keep observations, inferred abstractions, reflections, retrieval indexes, active context, learned policies and model weights distinct. An index helps locate records; a reflection is a generated interpretation, not validated evidence. Retrieval/recombination do not by themselves establish abstraction, revision, transfer or representational expansion.",
      "The proposed A–D comparison is a study design, not a reported result. Keep held-out scenes out of memory consolidation and training; control information, model settings, retrieval budgets and assessment to attribute differences. The cited paper studies simulated behavior, not evidence that StoryTown acquired filmmaking judgment."
    ]
  },
  "learning_objectives": [
    "Identify active context, episodic records, semantic abstractions and procedural implementations.",
    "Distinguish external memory and retrieval from model parameter adaptation.",
    "Separate storage, accuracy, retrieval and application failures.",
    "Explain how consolidation can erase exceptions and how revision can preserve evidence.",
    "Design held-out comparisons of memory systems without confusing recall with transfer."
  ],
  "prerequisites": [
    "Phase 1 concepts: agents, tools and structured state",
    "No installation needed for reading, comprehension or notebook exercises"
  ],
  "vocabulary": [
    {
      "term": "Working memory / active context",
      "definition": "The information supplied for the current model inference; a functional analogy to human working memory, not an equivalent mechanism."
    },
    {
      "term": "Episodic memory",
      "definition": "A record of a specific interaction or event with its context, decision and evidence."
    },
    {
      "term": "Semantic / conceptual memory",
      "definition": "General knowledge, relationships or abstractions; in an application these may be externally stored statements."
    },
    {
      "term": "Procedural knowledge",
      "definition": "Skills or procedures whose implementation may be application code, retrieved strategies, instructions or trained behavior."
    },
    {
      "term": "Parametric memory",
      "definition": "Patterns and capabilities represented in trained model weights."
    },
    {
      "term": "External memory",
      "definition": "Records stored outside model parameters; persistence depends on the actual storage implementation."
    },
    {
      "term": "Retrieval index",
      "definition": "A data structure used to locate records. An index is distinct from the records, their interpretation and active context."
    },
    {
      "term": "Reflection",
      "definition": "A generated interpretation of prior observations. Its usefulness and accuracy require evaluation."
    },
    {
      "term": "Consolidation / abstraction",
      "definition": "Transforming episodes into compact generalizations while retaining supporting evidence and exceptions."
    },
    {
      "term": "Revision",
      "definition": "Changing an inferred principle in response to evidence without silently rewriting the underlying observation."
    },
    {
      "term": "Learned policy",
      "definition": "A decision strategy acquired or adjusted through experience; its representation may be external or parametric and must be specified."
    },
    {
      "term": "Transfer",
      "definition": "Applying what was acquired to meaningfully new situations, tested with held-out tasks."
    },
    {
      "term": "Recombination",
      "definition": "Combining existing retrieved information; this alone does not establish a new abstraction or representation."
    },
    {
      "term": "Representational expansion",
      "definition": "An increase in the distinctions a system can represent and use. Fluent new wording alone is not evidence of this."
    }
  ],
  "research_references": [
    {
      "title": "Generative Agents: Interactive Simulacra of Human Behavior — Park et al. (2023)",
      "url": "https://arxiv.org/abs/2304.03442",
      "verified": "2026-10-23",
      "note": "Architecture for storing experiences, forming reflections and retrieving them to plan simulated behavior. Read to inspect mechanisms; the list example is not a reproduction, and the paper does not establish StoryTown performance."
    }
  ],
  "software_requirements": [
    {
      "title": "Python 3 tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional local exercise only. Use an installed Python 3 interpreter; no pip dependencies, API access or GPU needed. Check python3 --version (Windows: py --version). If unavailable, use the browser reading exercise instead."
    }
  ],
  "practical_exercises": [
{
  "id": "mechanism-lab",
  "title": "Store and retrieve an episode",
  "environment": "Browser",
  "instructions": "Use the lab to store a rejection under a scene ID. Query a different ID, then the exact ID. Reset the example memory and observe what disappears.",
  "expected": "Exact matching returns only matching episodes. No abstraction is formed; reset clears the session-only lab records.",
  "troubleshooting": "Lab records are intentionally temporary; personal notes are separately saved through the Academy notebook."
},
    {
      "id": "memory-trace",
      "title": "Trace the list example without executing it",
      "environment": "Browser",
      "instructions": "Read Part 11 and predict retrieve_by_scene for confrontation_04 and for a different ID. Record what is stored and what enters a model's context. This is a reading/notebook activity, not browser Python execution.",
      "expected": "The matching ID returns the stored episode; a different ID returns an empty list. No model is called and no weights change.",
      "troubleshooting": "Exact matching does not find dramatic similarity. No returned episode should be confused with a generalized preference."
    },
    {
      "id": "run-list-memory",
      "title": "Run the supplied memory example locally",
      "environment": "Local Python",
      "instructions": "Prerequisite: Python 3. Save the complete code below as memory_demo.py. Run python3 memory_demo.py (Windows: py memory_demo.py). No package installation is required. Then try retrieve_by_scene with an unseen scene identifier.",
      "expected": "One record with scene confrontation_04, proposal slow dolly-in, decision rejected and reason reveals emotional shift too early. An unseen ID returns []. Restarting resets the list; nothing is durably saved.",
      "troubleshooting": "Run both code blocks together and preserve indentation. If Python is unavailable, read the trace instead. Re-running remember in the same process appends duplicate episodes; this example has no deduplication.",
      "code": "memories = []\n\ndef remember(scene, proposal, decision, reason):\n    episode = {\n        \"scene\": scene,\n        \"proposal\": proposal,\n        \"decision\": decision,\n        \"reason\": reason\n    }\n    memories.append(episode)\n\ndef retrieve_by_scene(scene):\n    return [\n        memory\n        for memory in memories\n        if memory[\"scene\"] == scene\n    ]\n\nremember(\n    scene=\"confrontation_04\",\n    proposal=\"slow dolly-in\",\n    decision=\"rejected\",\n    reason=\"reveals emotional shift too early\"\n)\nresults = retrieve_by_scene(\"confrontation_04\")\nprint(results)\n"
    },
    {
      "id": "consolidation-design",
      "title": "Preserve evidence and exceptions across films",
      "environment": "Browser",
      "instructions": "Answer the final question in your notebook. Keep film-specific episodes and a tentative principle with its supporting and contradicting evidence. Describe which film, dramatic intention and subjective/observational stance would guide retrieval for film four.",
      "expected": "A conditional memory design with provenance and revision criteria, not a universal handheld ban. Your creative preference is ungraded.",
      "troubleshooting": "Do not overwrite the recorded decisions when you revise a hypothesis. Mark uncertainty and ask the filmmaker when context is insufficient."
    },
    {
      "id": "memory-study",
      "title": "Design the A–D memory experiment",
      "environment": "Browser",
      "instructions": "Using Part 12, specify training/experience scenes and held-out evaluation scenes, a blinded rubric, retrieval/context budgets and unchanged model settings where applicable. Track storage, retrieval relevance and decision quality separately. No models are run here.",
      "expected": "A plan that can distinguish access to useful information, externally stored abstraction, parameter adaptation and transfer; no fabricated outcomes.",
      "troubleshooting": "Exclude evaluation scenes from fine-tuning and consolidation. More examples or tokens can confound the comparison; record them."
    }
  ],
  "comprehension_tests": [
    {
      "id": "episode-type",
      "prompt": "StoryTown remembers rejecting a dolly-in in a particular confrontation scene. What kind of memory is that?",
      "options": [
        "An episodic memory.",
        "A trained policy.",
        "A universal cinematic principle."
      ],
      "answer": 0,
      "explanation": "An episodic memory. It records a particular interaction."
    },
    {
      "id": "stored-abstraction",
      "prompt": "StoryTown stores the generalized principle that you often delay visual disclosure when tension depends on uncertainty. What is it?",
      "options": [
        "Only active context.",
        "A semantic abstraction.",
        "Proof of new model parameters."
      ],
      "answer": 1,
      "explanation": "A semantic abstraction, assuming the system stores that generalized principle."
    },
    {
      "id": "weight-attribution",
      "prompt": "A retrieved directing preference improves a shot proposal. Does that prove model parameters changed?",
      "options": [
        "Yes: any better behavior proves a weight update.",
        "No: the improvement could come entirely from external memory and retrieval."
      ],
      "answer": 1,
      "explanation": "No. The improvement could come entirely from external memory and retrieval."
    },
    {
      "id": "retrieval-failure",
      "prompt": "Relevant decisions were stored correctly, but the system returns irrelevant records. What is the primary failure?",
      "options": [
        "The camera model's resolution.",
        "Storage capacity.",
        "Retrieval."
      ],
      "answer": 2,
      "explanation": "Assuming the relevant information was stored correctly, it’s a retrieval problem."
    }
  ],
  sections: lesson21Sections
};

