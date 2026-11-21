import type { Lesson } from "./curriculum";
import { lesson34Sections } from "./lesson-3-4-sections";

export const lesson34: Lesson = {

  "phase_id": 3,
  "module_id": "3.4",
  "title": "Generalization, Transfer, and Representation",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 65,
  "listening_duration": "30–35 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 3.4 — complete message supplied 2026-10-29",
    "sha256": "67f3dd51cb0acf997b6de1dcc88798e5fe766facb15b0915c6cd40beb4231fc3",
    "original_url": "/academy/lectures/3.4-supplied.txt",
    "review_notes": [
      "The initial response to the previous exercise, introduction, Parts 1–29 and Phase 3 completion are preserved in order. Only code fences, invisible citation artifacts and explicitly marked notation repairs are applied. The archive is a normalized transcript, not a byte-for-byte chat export.",
      "Canonical position: Phase 3 lesson 4 / lesson 12 of 32 overall. The archive retains the supplied Lesson 4 of 32 header. Its closing text describes completing four Phase 3 lessons in the originating conversation. Full lessons 3.2 and 4.1 were imported as drafts on 2026-11-03.",
      "Parts 3 and 7 explicitly restore missing X/Y and x/f_theta/theta/z labels. Equations are transcribed into readable notation for narration. The archive retains the original omissions. A fictional shot recommendation Y is not a unique universal artistic truth; the task must define outputs and scoring.",
      "The Part 10 lab calculates Euclidean translations of 2D points, not a trained model or real Coverage state. Moving the camera and both actors together preserves relative displacement/distance and changes absolute positions predictably. Moving only an actor changes camera-relative geometry. No optics, field of view, walls, occlusion or production blocking validation is implemented.",
      "The Part 19 lab uses exactly three hand-assigned feature dimensions and the supplied preset values, not learned embeddings, representation probing or model training. Cosine is a direction comparison, not a probability of relevance or good judgment. Positive scaling leaves nonzero cosine unchanged while magnitude and Euclidean distance change.",
      "The supplied Python returns 0.0 for a zero-norm vector by convention. Geometric cosine is undefined there; the browser explicitly labels it undefined instead of implying orthogonality. The Python zip operation can silently truncate mismatched lengths; the lab uses fixed equal-length vectors.",
      "Euclidean distance and magnitude are supplementary comparisons, not established replacements for cosine in artistic retrieval. Scaling can produce values above 1; these are geometric test values, not validated ratings. No similarity score proves transfer, causal structure, robust concepts or model understanding.",
      "Covariate, label and concept shift are assumptions about specified distributions and representations. Changed lighting or genre alone does not prove one formal shift model. Adding intention to the observed input can change how a discrepancy is classified. Invariance across training environments in IRM is distinct from the geometric translation property demonstrated here and does not guarantee universal OOD success.",
      "Probing demonstrates decodability under the probe/evaluation conditions, not that information causes the original decision. Interventions also need appropriate controls. Match information, prompts, compute and evaluation groups when comparing raw episodes with episodes plus abstractions; richer instructions are an alternative explanation.",
      "Philosophy connections remain bounded analogies. Learned representations are not Platonic Forms or proof of human-like understanding. Chair/stool categories require an explicit labeling scheme; a classification mistake alone does not settle whether a model has a concept. The river saying is preserved as a later formulation associated with Heraclitus.",
      "All four paper links and the official Python math resource were checked on 2026-10-29. Lake/Baroni first appeared as a 2017 preprint and at ICML 2018. The arXiv causal-representation title uses Towards; the supplied lecture citation uses Toward. No paper results are reproduced or claimed for StoryTown."
    ]
  },
  "learning_objectives": [
    "Specify which changes a generalization claim covers, rather than treating unseen examples as a universal test.",
    "Distinguish covariate, label and concept shift under their stated conditional assumptions.",
    "Explain invariance versus equivariance using absolute coordinates and camera-relative geometry.",
    "Distinguish hand-assigned features, learned representations, decodability and causal use.",
    "Identify shortcut learning and overgeneralization with counterexamples and scoped artistic intentions.",
    "Design grouped, held-out comparisons of raw memory and abstractions without confounding information, evaluator style or computational budget."
  ],
  "prerequisites": [
    "Lesson 3.3 — Statistics and Reproducibility",
    "Lesson 3.2 — Baselines, Ablations, and Causal Attribution",
    "No installation, API key or GPU needed for browser exercises"
  ],
  "vocabulary": [
    {
      "term": "Generalization",
      "definition": "Useful performance on examples or tasks excluded from learning/adaptation, with the relevant changes and population specified."
    },
    {
      "term": "Distribution shift",
      "definition": "A difference between the learning and evaluation distributions."
    },
    {
      "term": "Covariate shift",
      "definition": "Changing P(X) while assuming P(Y given X) stays fixed."
    },
    {
      "term": "Label shift",
      "definition": "Changing P(Y) while assuming P(X given Y) stays fixed."
    },
    {
      "term": "Concept shift",
      "definition": "A change in the conditional relationship between observed inputs and desired outputs, relative to the chosen representation."
    },
    {
      "term": "Representation",
      "definition": "An encoding that preserves some distinctions for downstream operations while omitting others."
    },
    {
      "term": "Invariance",
      "definition": "An output property remains unchanged under a specified transformation."
    },
    {
      "term": "Equivariance",
      "definition": "An output transforms predictably in correspondence with a transformation of its input."
    },
    {
      "term": "Shortcut learning",
      "definition": "Reliance on a pattern that helps on familiar benchmarks but fails under relevant new conditions."
    },
    {
      "term": "Compositional generalization",
      "definition": "Using familiar components or relationships in combinations withheld from learning."
    },
    {
      "term": "Probe",
      "definition": "An analysis or trained decoder testing what information can be recovered from representations; decodability is not proof of causal use."
    },
    {
      "term": "Robustness",
      "definition": "Appropriately stable or appropriately changing behavior under specified disturbances or transformations."
    },
    {
      "term": "Interpolation / extrapolation",
      "definition": "Prediction within or beyond a region covered by examples, relative to a representation and task."
    }
  ],
  "research_references": [
    {
      "title": "Shortcut Learning in Deep Neural Networks — Geirhos et al. (2020)",
      "url": "https://arxiv.org/abs/2004.07780",
      "verified": "2026-10-29",
      "note": "Patterns that succeed on familiar benchmarks can fail under harder conditions. The filmmaking examples are hypotheses, not a reproduction of this perspective article."
    },
    {
      "title": "Invariant Risk Minimization — Arjovsky et al. (2019)",
      "url": "https://arxiv.org/abs/1907.02893",
      "verified": "2026-10-29",
      "note": "Investigates invariant predictors across training environments. The coordinate lab demonstrates Euclidean translation, not IRM or a guarantee of OOD generalization."
    },
    {
      "title": "Generalization without Systematicity: On the Compositional Skills of Sequence-to-Sequence Recurrent Networks — Lake and Baroni (2018)",
      "url": "https://arxiv.org/abs/1711.00350",
      "verified": "2026-10-29",
      "note": "SCAN and systematic compositional evaluation. First preprint 2017, ICML 2018. Findings for the tested recurrent networks should not be universalized to every current model."
    },
    {
      "title": "Towards Causal Representation Learning — Schölkopf et al. (2021)",
      "url": "https://arxiv.org/abs/2102.11107",
      "verified": "2026-10-29",
      "note": "The arXiv title uses Towards; the supplied citation uses Toward. Reviews causal structure, representation learning and transfer challenges, not guaranteed discovery of artistic causes."
    }
  ],
  "software_requirements": [
    {
      "title": "Python math module",
      "url": "https://docs.python.org/3/library/math.html",
      "instructions": "Optional Python 3 standard library only. Check python3 --version (Windows: py --version). Save the complete numerical example as scene_similarity.py and run python3 scene_similarity.py (Windows: py scene_similarity.py). No packages, model account, API key or GPU required."
    }
  ],
  "practical_exercises": [
    {
      "id": "translate-blocking",
      "title": "Move everything, then move one actor",
      "environment": "Browser",
      "instructions": "In Part 10, move the entire arrangement 3 meters right. Inspect absolute coordinates, relative displacement and distance. Then switch to moving only Actor A with the same shift.",
      "expected": "Whole translation: Actor A remains (2, 2) meters relative to camera, distance about 2.828 m. Actor-only move: relative position becomes (5, 2), distance about 5.385 m. Absolute positions follow the transformation.",
      "troubleshooting": "This is fictional 2D geometry, not an actual Coverage plan or blocking validator. Coincident actors and obstacles are not resolved. Read coordinates as well as the schematic."
    },
    {
      "id": "feature-similarity",
      "title": "Discover what cosine ignores",
      "environment": "Browser",
      "instructions": "In Part 19, start with comedy_scene and compare it to the fixed drama reference. Multiply the nonzero candidate by 0.5 and 2.0, then try zero. Edit one feature separately and compare the results.",
      "expected": "Initial comedy cosine is about 0.940 despite different magnitudes. Positive global scaling keeps cosine unchanged; distance and magnitude change. At zero, cosine is geometrically undefined, while the source Python returns 0.0 by convention.",
      "troubleshooting": "These are manually selected features, not trained embeddings or calibrated ratings. A high similarity is not evidence of a useful retrieved memory, artistic fit or transfer."
    },
    {
      "id": "python-similarity",
      "title": "Run and challenge the supplied scene representation",
      "environment": "Local Python",
      "instructions": "Save this full example as scene_similarity.py and run it with Python 3. Multiply a candidate vector by a positive constant and rerun; then test a zero vector. Keep all vectors the same length.",
      "expected": "drama_scene 1.0; thriller_scene 0.993; comedy_scene 0.94; documentary_scene 0.995. Positive scaling preserves nonzero cosine. The zero-vector convention returns 0.0.",
      "troubleshooting": "Preserve indentation and equal vector lengths. zip truncates mismatched sequences and does not validate dimensions. No feature-learning or parameter update occurs in this program.",
      "code": "import math\nscenes = {\n    \"drama_scene\": [0.8, 0.9, 0.7],\n    \"thriller_scene\": [0.9, 0.8, 0.6],\n    \"comedy_scene\": [0.3, 0.2, 0.1],\n    \"documentary_scene\": [0.7, 0.9, 0.8]\n}\ndef cosine_similarity(a, b):\n    dot = sum(\n        x * y for x, y in zip(a, b)\n    )\n    norm_a = math.sqrt(\n        sum(x * x for x in a)\n    )\n    norm_b = math.sqrt(\n        sum(y * y for y in b)\n    )\n    if norm_a == 0 or norm_b == 0:\n        return 0.0\n    return dot / (norm_a * norm_b)\nreference = scenes[\"drama_scene\"]\nfor name, features in scenes.items():\n    similarity = cosine_similarity(\n        reference,\n        features\n    )\n    print(\n        name,\n        round(similarity, 3)\n    )"
    },
    {
      "id": "design-ood-groups",
      "title": "Define meaningful held-out changes",
      "environment": "Browser",
      "instructions": "In your notebook, use Part 25 to specify no-memory, raw-memory and abstraction conditions with matched information/budgets. Define familiar, new-surface, new-production-condition, counterexample and preference-inapplicable groups. Include earlier-task retention and blinded artistic evaluation.",
      "expected": "A falsifiable comparison with test combinations excluded from development, per-group results, uncertainty and negative-transfer analysis. A genre name alone is not an OOD specification.",
      "troubleshooting": "A stored abstraction may simply be clearer instructions or additional information. Separate that explanation from acquired representations or parameter learning."
    },
    {
      "id": "diagnose-static-rule",
      "title": "Diagnose the remembered static-camera rule",
      "environment": "Browser",
      "instructions": "Answer the original Part 29 question in your notebook. Preserve the twenty episodes but test scope, intention representation, retrieval choice, precedence and reasoning separately. Propose an intervention or ablation for each candidate failure.",
      "expected": "A reasoned diagnosis and experiment rather than a universal claim that a running character always requires handheld cinematography. The explicit current intention must not be silently overridden by an inferred historical preference.",
      "troubleshooting": "Several mechanisms can produce the same output. Contrast pairs and controlled interventions help distinguish them; no automatic grading of the artistic choice is added."
    }
  ],
  "comprehension_tests": [
    {
      "id": "translation-property",
      "prompt": "Camera and actors all translate right by the same amount in the toy plane. What stays invariant?",
      "options": [
        "All absolute x-coordinates.",
        "Actor-to-camera displacement and distance."
      ],
      "answer": 1,
      "explanation": "Relative geometry stays fixed under a common translation. Absolute coordinates change predictably, demonstrating equivariance."
    },
    {
      "id": "cosine-scaling",
      "prompt": "Multiplying a nonzero feature vector by a positive constant leaves cosine unchanged. Does that establish artistic equivalence?",
      "options": [
        "No: the metric ignores magnitude and may omit distinctions needed for the task.",
        "Yes: equal cosine means identical meaning."
      ],
      "answer": 0,
      "explanation": "A representation/metric must be evaluated for the decision it supports. The hand-assigned features do not learn or prove a dramatic relationship."
    },
    {
      "id": "probe-causality",
      "prompt": "A held-out probe recovers dramatic-intention labels from embeddings. What follows?",
      "options": [
        "The original model must use that information in its decisions.",
        "The probe has proved human-like understanding.",
        "The information is decodable under that test; causal use requires additional evidence."
      ],
      "answer": 2,
      "explanation": "Probe capacity, controls and interventions matter. Decodability alone does not identify the mechanism behind a recommendation."
    }
  ]
,
  sections: lesson34Sections
};
