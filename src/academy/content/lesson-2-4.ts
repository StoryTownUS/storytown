import type { Lesson } from "./curriculum";
import { lesson24Sections } from "./lesson-2-4-sections";

export const lesson24: Lesson = {

  "phase_id": 2,
  "module_id": "2.4",
  "title": "Continual Learning and Transfer",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 55,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 2.4 — complete message supplied 2026-10-29",
    "sha256": "2e7cb962e78b55cd2de935a4e87a2aed3e153f9351d2a5768a6fc36576d81477",
    "original_url": "/academy/lectures/2.4-supplied.txt",
    "review_notes": [
      "The introduction, Parts 1–21 and Phase 2 completion are preserved in order, including all philosophical connections and the ungraded nature-documentary question. Code fences, invisible link artifacts and the table presentation are normalized. The public archive retains the supplied damaged notation; it is a normalized transcript, not a byte-for-byte chat export.",
      "Canonical position: Phase 2 lesson 4, lesson 8 of 32 overall. The supplied header says Lesson 4 of 32. The archive preserves that discrepancy. Reading, narration and text download consume the same structured sections.",
      "Explicit editorial repairs in Parts 2 and 9 reconstruct missing T1/T2/T3 task labels, a model M label, and the subtraction sign in ΔP = P_after(T2) − P_before(T2). These are interpretations of the surrounding explanation, not silently preserved source notation. A change score alone is not a causal transfer estimate.",
      "All matrix scores are the supplied hypothetical values. The browser selects observations and compares scores; it performs no neural training, EWC, replay or adapter learning. Score points are not calibrated probabilities. There is no pre-sequence baseline or uncertainty estimate to establish forward transfer.",
      "The practical Python is an approved-only count table with exact-label lookup. It demonstrates neither abstraction nor transfer to an unseen goal. Ties select the first encountered leading camera; this is a program convention, not artistic judgment. Richer representations only create an opportunity to test transfer.",
      "Revisiting old examples during evaluation can reveal forgetting, but evaluation alone does not protect neural parameters; replay during training can affect updates. Do not equate software modules with architectural continual learning or preserved external records with preserved neural capability.",
      "Compare fixed models, prompt versions, tools, information and budgets with suitable controls, repeated held-out evaluations and no answer leakage. Distinguish pretraining, retrieved instructions, external adaptation and parameter changes. Near/far distance is task-dependent; the five achievement levels are proposed operational distinctions, not a universal intelligence scale.",
      "Philosophical connections are explicitly limited analogies, not proofs of computational mechanisms. Aristotle’s ethical phronēsis is not identical to artistic judgment; a software schema is not Kant’s transcendental categories. The nature-documentary example does not prohibit push-ins or establish the animal’s inner state.",
      "The IEEE landing page required JavaScript on direct retrieval. Title, authors, 2010 journal citation and document identifier were cross-checked against IEEE search metadata, the authors’ university publication page and the author-hosted paper. No StoryTown performance results are claimed."
    ]
  },
  "learning_objectives": [
    "Distinguish parameter forgetting from failures to retrieve or apply preserved external memories.",
    "Explain replay, parameter regularization and architectural separation without confusing them with ordinary application modules.",
    "Distinguish positive, negative, near, far, forward and backward transfer using explicit task comparisons.",
    "Read a sequential evaluation matrix and identify what cannot be concluded without baselines and uncertainty estimates.",
    "Explain why an approved-choice lookup does not generalize to an unseen goal.",
    "Design a held-out StoryTown experiment that separates directing experience from pretraining, prompts and answer leakage."
  ],
  "prerequisites": [
    "Lesson 2.3 — Abstraction, Consolidation, and Revision",
    "No API key, GPU or installation is needed for browser exercises"
  ],
  "vocabulary": [
    {
      "term": "Continual learning",
      "definition": "Acquiring useful capabilities over a sequence of experiences while retaining relevant earlier performance."
    },
    {
      "term": "Catastrophic forgetting",
      "definition": "Substantial loss of earlier task performance as subsequent training changes shared parameters."
    },
    {
      "term": "Replay",
      "definition": "Including selected earlier examples in later training to help preserve previous capabilities; evaluating old examples only measures retention."
    },
    {
      "term": "Regularization",
      "definition": "A constraint or penalty on updates; continual-learning methods may discourage changes to parameters important for earlier tasks."
    },
    {
      "term": "Elastic Weight Consolidation",
      "definition": "A method that estimates earlier-task parameter importance and penalizes changes accordingly; it does not freeze all knowledge or guarantee no forgetting."
    },
    {
      "term": "Transfer",
      "definition": "An effect of learning in a source setting on performance or learning in a target setting, established relative to an appropriate comparison."
    },
    {
      "term": "Negative transfer",
      "definition": "A harmful effect of source learning on target performance relative to the chosen baseline."
    },
    {
      "term": "Forward transfer",
      "definition": "An effect of earlier learning on later tasks, evaluated against a suitable baseline with the protocol specified."
    },
    {
      "term": "Backward transfer",
      "definition": "An effect of later learning on previously learned tasks, measured with evaluations of those earlier tasks."
    },
    {
      "term": "Stability–plasticity dilemma",
      "definition": "Balancing preservation of useful knowledge against the ability to change with new experience."
    },
    {
      "term": "Ontology",
      "definition": "Explicit domain concepts and relationships; a fixed schema can help comparison while hiding distinctions it cannot express."
    },
    {
      "term": "Answer leakage",
      "definition": "Evaluation-relevant answers or hints entering adaptation data or prompts and undermining claims of generalization."
    },
    {
      "term": "Induction",
      "definition": "Reasoning beyond observed cases; the Hume connection is philosophical context, not a machine-learning algorithm."
    }
  ],
  "research_references": [
    {
      "title": "Overcoming Catastrophic Forgetting in Neural Networks — Kirkpatrick et al. (2017)",
      "url": "https://arxiv.org/abs/1612.00796",
      "verified": "2026-10-29",
      "note": "Introduces EWC: selectively discouraging changes to parameters important for earlier tasks. Preprint first submitted in 2016, revised in 2017. The browser score viewer does not implement this method."
    },
    {
      "title": "Continual Lifelong Learning with Neural Networks: A Review — Parisi et al. (2019)",
      "url": "https://arxiv.org/abs/1802.07569",
      "verified": "2026-10-29",
      "note": "Survey of neural continual learning, interference and approaches to retention. The first preprint is from 2018; the revised/journal version is from 2019."
    },
    {
      "title": "A Survey on Transfer Learning — Pan and Yang (2010)",
      "url": "https://ieeexplore.ieee.org/document/5288526",
      "verified": "2026-10-29",
      "note": "Source/target domains, tasks and transfer settings. IEEE TKDE 22(10), 1345–1359; DOI 10.1109/TKDE.2009.191. Direct IEEE access may require JavaScript; bibliographic details also checked against the author-hosted paper."
    },
    {
      "title": "A Survey on Transfer Learning — author-hosted copy",
      "url": "https://www.cse.cuhk.edu.hk/~sinnopan/publications/TLsurvey_0822.pdf",
      "verified": "2026-10-29",
      "note": "Accessible copy hosted on Sinno Jialin Pan’s university site, of the same survey, not a fourth independent paper."
    }
  ],
  "software_requirements": [
    {
      "title": "Python 3 tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional local Python 3 only; no packages, API access or GPU. Check python3 --version (Windows: py --version), save the complete example as camera_preferences.py and run python3 camera_preferences.py (Windows: py camera_preferences.py)."
    }
  ],
  "practical_exercises": [
    {
      "id": "continual-matrix",
      "title": "Inspect all tasks, not just the newest one",
      "environment": "Browser",
      "instructions": "In Part 11, move to After C and inspect Drama, then Documentary. Compare each score with its own post-adaptation score. Then inspect Thriller before it received direct adaptation.",
      "expected": "Drama declines 80 → 68 (−12 points); Documentary declines 84 → 78 (−6). Thriller changes 50 → 56 before C, but this table lacks the baseline needed to establish forward transfer.",
      "troubleshooting": "All scores are hypothetical. The controls select a table row and task, not a real training method. Record your explanation in the notebook."
    },
    {
      "id": "preference-lookup",
      "title": "Edit experiences and discover the lookup boundary",
      "environment": "Browser",
      "instructions": "In Part 16, run the default unknown create_loneliness query, then preserve_ambiguity. Add an approved experience with the exact unknown label, rerun, then set its approved field to false. Create equal counts for two cameras and inspect the tie explanation.",
      "expected": "Unknown goal: insufficient_evidence. preserve_ambiguity: static. Adding an exact approved example permits recall, not transfer; a tie follows first encounter, not artistic merit.",
      "troubleshooting": "Use JSON true/false, double quotes, at most 30 records and no Python. Invalid input clears prior output. Labels match exactly. All edits are session-only; save observations in the notebook."
    },
    {
      "id": "transfer-scope",
      "title": "Test whether the old principle belongs here",
      "environment": "Browser",
      "instructions": "Use the Part 15 comparison cards. Choose the documentary, comedy and emotional-overwhelm examples. Name a missing condition before revealing the prewritten alternative.",
      "expected": "The current intent, evidence and audience relationship determine whether a principle might apply. Copying a technique is not enough; no artistic choice is universally graded.",
      "troubleshooting": "The cards are prewritten examples, not a model judging your directing. Use the final question for your own answer."
    },
    {
      "id": "local-python",
      "title": "Run the exact approved-choice baseline",
      "environment": "Local Python",
      "instructions": "Save the full code below as camera_preferences.py. Run it with Python 3; no extra packages. Add an approved create_loneliness example and rerun. Try a tied count and reverse the first occurrence of the tied choices.",
      "expected": "Initially: static, handheld, handheld, insufficient_evidence on separate lines. Exact added labels enable lookup. Ties use dictionary insertion order. No weights change and no semantic generalization occurs.",
      "troubleshooting": "Preserve indentation and Python True/False. If Python is unavailable, use the JSON browser exercise. The code does not persist memory after the process exits.",
      "code": "experiences = [\n    {\n        \"goal\": \"preserve_ambiguity\",\n        \"camera\": \"static\",\n        \"approved\": True\n    },\n    {\n        \"goal\": \"create_immediacy\",\n        \"camera\": \"handheld\",\n        \"approved\": True\n    },\n    {\n        \"goal\": \"express_instability\",\n        \"camera\": \"handheld\",\n        \"approved\": True\n    }\n]\ndef learn_preferences(experiences):\n    memory = {}\n    for experience in experiences:\n        goal = experience[\"goal\"]\n        if experience[\"approved\"]:\n            memory.setdefault(goal, {})\n            camera = experience[\"camera\"]\n            memory[goal][camera] = (\n                memory[goal].get(camera, 0) + 1\n            )\n    return memory\nmemory = learn_preferences(experiences)\ndef recommend_camera(goal, memory):\n    if goal not in memory:\n        return \"insufficient_evidence\"\n    choices = memory[goal]\n    return max(choices, key=choices.get)\nprint(recommend_camera(\n    \"preserve_ambiguity\",\n    memory\n))\nprint(recommend_camera(\n    \"create_immediacy\",\n    memory\n))\nprint(recommend_camera(\n    \"express_instability\",\n    memory\n))\nprint(recommend_camera(\n    \"create_loneliness\",\n    memory\n))"
    },
    {
      "id": "storytown-transfer-test",
      "title": "Plan a controlled drama-to-documentary experiment",
      "environment": "Browser",
      "instructions": "In the notebook, specify source directing episodes, held-out target scenes, an unchanged base-model condition, a memory condition, a rubric, blinded evaluators and repeated comparisons. Include a case where transferring the old rule should fail.",
      "expected": "A plan that distinguishes useful transfer from pretraining, explicit hints and negative transfer while checking retention on earlier scenes.",
      "troubleshooting": "Do not consolidate on held-out scenes. Keep model, prompt template, tools and budget comparable and report uncertainty. No external model or GPU run is required for this planning exercise."
    }
  ],
  "comprehension_tests": [
    {
      "id": "lookup-not-transfer",
      "prompt": "An exact-goal lookup returns insufficient_evidence for create_loneliness. What does that show?",
      "options": [
        "It has not stored an approved example for that exact label; this mechanism cannot infer semantic transfer.",
        "The model forgot its neural weights.",
        "Loneliness can never be filmed."
      ],
      "answer": 0,
      "explanation": "The toy program stores approved counts by exact labels. It has no semantic representation or neural model."
    },
    {
      "id": "latest-task",
      "prompt": "After C scores 88 on Thriller, but Drama falls from 80 to 68. Is the latest score enough to establish successful continual learning?",
      "options": [
        "Yes, only the newest task matters.",
        "No. Earlier-task retention and appropriate baselines also matter."
      ],
      "answer": 1,
      "explanation": "The fictional matrix reveals a tradeoff that a latest-task-only evaluation would hide. Causal claims need stronger evidence."
    },
    {
      "id": "baseline-attribution",
      "prompt": "StoryTown makes a strong documentary recommendation after directing memories are added. What helps attribute the improvement?",
      "options": [
        "A persuasive explanation of the shot.",
        "Calling the memory a learned policy.",
        "Matched comparisons with the same base model without those memories, held-out scenes, repeated measurements and leakage controls."
      ],
      "answer": 2,
      "explanation": "Good output alone cannot separate pretraining, context, retrieval or adaptation. Specify the mechanism and control alternatives."
    }
  ]
,
  sections: lesson24Sections
};
