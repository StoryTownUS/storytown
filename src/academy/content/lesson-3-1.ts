import type { Lesson } from "./curriculum";
import { lesson31Sections } from "./lesson-3-1-sections";

export const lesson31: Lesson = {

  "phase_id": 3,
  "module_id": "3.1",
  "title": "Benchmarks and Evaluation Harnesses",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 55,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 3.1 — complete message supplied 2026-10-29",
    "sha256": "c4c9a3278a825bc975bda19ab1decbb7a532abb274ab02cde23652e7621843cd",
    "original_url": "/academy/lectures/3.1-supplied.txt",
    "review_notes": [
      "The full introduction, Parts 1–23 and final Academy-position section are preserved in order, including Popper, measurement philosophy, Goodhart, all Python examples and the original open comprehension exercise. Only code fences and invisible link artifacts are normalized; the archive is not a byte-for-byte chat export.",
      "Canonical position: Phase 3 lesson 1, lesson 9 of 32 overall. The supplied header says Lesson 1 of 32; it is retained in the archive for traceability. Reading, narration and text download share one structured section source.",
      "The browser harness checks exact labels in learner-edited fixture arrays. It does not verify actual camera constraints, filmmaking quality, learned judgment or model behavior. Duplicate output labels do not increase credit. Its mean case score is an added report summary; the supplied Part 13 Python prints only the two per-case dictionaries.",
      "All supplied scores are hypothetical. The four-pair average difference of 0.075 is 7.5 percentage points on a normalized 0–1 score scale, not a 7.5 percent relative improvement or a significance estimate. scene_004 regresses by 0.05 even though the mean improves. Floating-point printing may show more decimal digits than the narrative.",
      "The label fixtures, prewritten contrast cards and edited score table are public teaching data, not a secured benchmark, a randomized human evaluation or an LLM judge. The downloadable report captures fixture inputs, checks, suite/scorer versions and explicit absent model/prompt fields; no real model cost, tool trace or learning result is fabricated.",
      "Criteria agreement does not establish validity or universal artistic correctness. Contrast pairs test sensitivity to meaningful conditions; they do not require every camera movement to change when intent changes. Multiple appropriate solutions remain possible.",
      "For before/after evaluations with new scenes, match or counterbalance difficulty and randomize assignment; avoid conflating a changed test set with learning. Keep model, prompts, tools, information and budgets controlled, retain per-case failures, repeat measurements and exclude held-out material from development.",
      "LLM-judge position, verbosity and related biases require validation against appropriate human judgments. Blinding reduces some biases but does not eliminate them. A pilot of 30–50 scenarios is a proposed starting point, not a sample-size guarantee. Agreement measures require settings suited to their assumptions.",
      "Popper’s falsifiability and the Plato comparison remain bounded philosophical framing, not a substitute for statistical inference. Popper bibliographic dates are corroborated by LSE’s historical account; the publisher/DOI page was inaccessible during verification. All three AI paper references and Python documentation were verified directly.",
      "Observability should record available outputs, inputs, versions, retrievals and state transitions; logs are not proof of private internal reasoning or successful learning. No new AI endpoint, provider call, authentication or database is introduced."
    ]
  },
  "learning_objectives": [
    "Distinguish a benchmark score from the broader capability it is intended to measure.",
    "Describe the cases, system configuration, scoring, outputs and traceability an evaluation harness needs.",
    "Separate deterministic technical checks from human artistic judgments and validate LLM judges.",
    "Run the supplied label-membership evaluation and explain why passing it does not establish creative quality.",
    "Inspect paired outcomes and regressions instead of relying only on a mean score.",
    "Design contrast pairs and held-out, controlled comparisons that could challenge a claim of learning."
  ],
  "prerequisites": [
    "Lesson 2.4 — Continual Learning and Transfer",
    "Browser labs require no installation, API key or GPU"
  ],
  "vocabulary": [
    {
      "term": "Benchmark",
      "definition": "A specified task collection and evaluation procedure that provides evidence about defined performance, not intelligence as a whole."
    },
    {
      "term": "Evaluation harness",
      "definition": "Software that runs cases, captures experimental conditions and outputs, applies scoring, and produces traceable reports."
    },
    {
      "term": "Operational definition",
      "definition": "The concrete observation or measurement procedure used to investigate an abstract construct."
    },
    {
      "term": "Construct validity",
      "definition": "Whether a measurement supports the interpretation about the capability or construct being investigated."
    },
    {
      "term": "Falsifiability",
      "definition": "Exposure of a claim to observations that could challenge it; philosophical framing that does not replace statistical or methodological care."
    },
    {
      "term": "Goodhart’s law",
      "definition": "A warning that optimizing a proxy metric can weaken its relationship to the underlying objective."
    },
    {
      "term": "Blinded pairwise comparison",
      "definition": "Judging two outputs without disclosed condition identities, with balanced or randomized presentation and a stated criterion."
    },
    {
      "term": "Inter-rater agreement",
      "definition": "Consistency among evaluators under specified criteria; high agreement alone does not establish correctness or validity."
    },
    {
      "term": "LLM-as-judge",
      "definition": "Using a language model to assess outputs, with bias and validation limits that depend on the task."
    },
    {
      "term": "Regression",
      "definition": "A loss in previously working behavior or measured performance after a change."
    },
    {
      "term": "Contrast pair",
      "definition": "Closely matched cases differing in a meaningful variable, used to test sensitivity to that variable."
    },
    {
      "term": "Held-out test set",
      "definition": "Evaluation material withheld from development and configuration selection; repeated tuning against it compromises independence."
    },
    {
      "term": "Observability",
      "definition": "Records of available system events and conditions that help explain behavior; separate from judging its quality."
    }
  ],
  "research_references": [
    {
      "title": "Holistic Evaluation of Language Models — Liang et al. (2022)",
      "url": "https://arxiv.org/abs/2211.09110",
      "verified": "2026-10-29",
      "note": "HELM organizes scenarios and multiple metrics to expose coverage and tradeoffs. This lesson borrows evaluation principles, not a validated filmmaking benchmark."
    },
    {
      "title": "Dynabench: Rethinking Benchmarking in NLP — Kiela et al. (2021)",
      "url": "https://arxiv.org/abs/2104.14337",
      "verified": "2026-10-29",
      "note": "Dynamic human-and-model-in-the-loop dataset construction and assessment. Dynamic benchmarking does not remove the need for independent evaluation."
    },
    {
      "title": "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena — Zheng et al. (2023)",
      "url": "https://arxiv.org/abs/2306.05685",
      "verified": "2026-10-29",
      "note": "Examines LLM evaluation, human agreement and biases including position and verbosity. Its findings are not evidence that any judge measures artistic quality in StoryTown."
    }
  ],
  "software_requirements": [
    {
      "title": "Python 3 tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional Python 3 only, no packages, external model or GPU. Check python3 --version (Windows: py --version). Save each complete example separately, then run python3 filename.py (Windows: py filename.py)."
    }
  ],
  "practical_exercises": [
    {
      "id": "label-harness",
      "title": "Make a label checker succeed without proving artistic quality",
      "environment": "Browser",
      "instructions": "Run the Part 13 fixture harness. Add no_dialogue to scene_002 and rerun; try duplicates and an empty [] output. Inspect and download the report. State which capability remains unmeasured.",
      "expected": "Initially case scores 1.00 and 0.50, mean 0.75. Adding the missing label raises the mean to 1.00; duplicate labels add no credit. Artistic quality and learning remain not evaluated.",
      "troubleshooting": "Use valid JSON arrays under both exact scene IDs. Missing or unknown scene IDs produce visible errors; edits clear stale results. Nothing executes submitted code. Save observations in the notebook; exports contain your fixture data."
    },
    {
      "id": "paired-results",
      "title": "Find the regression hidden by the average",
      "environment": "Browser",
      "instructions": "Inspect Part 14’s four hypothetical paired cases. Identify scene_004, then edit its memory score and recompute. Compare case-level differences with the mean.",
      "expected": "Original means 0.6625 and 0.7375 differ by 7.5 points on the 0–1 scale; scene_004 falls by 5.0 points. A mean improvement is not proof of causation or statistical reliability.",
      "troubleshooting": "All eight scores must be present, finite numbers between 0 and 1. Reset restores the supplied values. No cases are silently dropped."
    },
    {
      "id": "contrast-pair",
      "title": "Change intention while holding action constant",
      "environment": "Browser",
      "instructions": "Use the Part 18 selector to switch the toothbrush scene from unease to comedy. Explain what a label checker could miss, then reveal the prewritten candidate and evaluation question.",
      "expected": "The relevant dramatic criteria change even though action and example constraints are held constant. Neither a stock suggestion nor a rewritten one is automatically artistically correct.",
      "troubleshooting": "The cards are teaching fixtures, not generated model outputs or a blinded experiment. Do not use them as private test cases."
    },
    {
      "id": "python-harness",
      "title": "Run the supplied local evaluation harness",
      "environment": "Local Python",
      "instructions": "Save this example as mini_eval.py and run it with Python 3. Add the missing no_dialogue label to scene_002. Optionally compute the mean of results as a separate extension.",
      "expected": "The original program prints {'id': 'scene_001', 'score': 1.0} and {'id': 'scene_002', 'score': 0.5}. It does not print the mean; the narrative’s 0.75 is calculated from those two scores.",
      "troubleshooting": "Preserve indentation and dictionary keys. A missing scene output raises KeyError and empty required lists would divide by zero; a production harness needs validation. The browser exercise handles its fixed suite explicitly.",
      "code": "test_cases = [\n    {\n        \"id\": \"scene_001\",\n        \"required\": [\n            \"static_camera\",\n            \"single_camera\"\n        ]\n    },\n    {\n        \"id\": \"scene_002\",\n        \"required\": [\n            \"wide_shot\",\n            \"no_dialogue\"\n        ]\n    }\n]\nsystem_outputs = {\n    \"scene_001\": [\n        \"static_camera\",\n        \"single_camera\"\n    ],\n    \"scene_002\": [\n        \"wide_shot\"\n    ]\n}\ndef evaluate_case(test_case, output):\n    requirements = test_case[\"required\"]\n    satisfied = sum(\n        requirement in output\n        for requirement in requirements\n    )\n    return satisfied / len(requirements)\nresults = []\nfor test_case in test_cases:\n    case_id = test_case[\"id\"]\n    output = system_outputs[case_id]\n    score = evaluate_case(\n        test_case,\n        output\n    )\n    results.append({\n        \"id\": case_id,\n        \"score\": score\n    })\nfor result in results:\n    print(result)"
    },
    {
      "id": "python-comparison",
      "title": "Compute the supplied paired means locally",
      "environment": "Local Python",
      "instructions": "Save as compare_scores.py and run with Python 3. Inspect the fourth pair separately rather than reporting only the mean.",
      "expected": "Baseline approximately 0.6625, memory 0.7375, difference 0.075. Floating-point output may contain additional decimal digits; multiply the difference by 100 for percentage points.",
      "troubleshooting": "The toy average function assumes nonempty lists and does not check aligned case IDs or valid ranges. Preserve paired identities in a real harness.",
      "code": "baseline_scores = [\n    0.60,\n    0.75,\n    0.50,\n    0.80\n]\nmemory_scores = [\n    0.70,\n    0.85,\n    0.65,\n    0.75\n]\ndef average(values):\n    return sum(values) / len(values)\nbaseline_average = average(\n    baseline_scores\n)\nmemory_average = average(\n    memory_scores\n)\nimprovement = (\n    memory_average - baseline_average\n)\nprint(\"Baseline:\", baseline_average)\nprint(\"Memory:\", memory_average)\nprint(\"Difference:\", improvement)"
    },
    {
      "id": "redesign-experiment",
      "title": "Challenge the claim of learned artistic judgment",
      "environment": "Browser",
      "instructions": "Answer the original Part 23 question in your notebook. Identify what the LLM judge measured, alternative causes of higher scores, a blinded human assessment, matched held-out contrast pairs, regression checks and conditions that would weaken the claim.",
      "expected": "A specific evaluation plan distinguishing prose fluency, retrieval, instruction changes, pretraining and useful adaptation from directing experience. The open research exercise is not automatically graded.",
      "troubleshooting": "Keep evaluation material out of prompt tuning and consolidation; use comparable scenes and budgets, repeat measurements, preserve disagreement and report uncertainty. No live-model experiment is required here."
    }
  ],
  "comprehension_tests": [
    {
      "id": "label-validity",
      "prompt": "The fixture harness scores an output 1.00 because all labels are present. What does it establish?",
      "options": [
        "The filmmaking is excellent.",
        "Every specified label was present in this data; actual shot quality and learning were not evaluated.",
        "The model changed its weights."
      ],
      "answer": 1,
      "explanation": "Exact membership is a narrow operational check. Labels can be asserted without satisfying the real-world requirement."
    },
    {
      "id": "judge-attribution",
      "prompt": "A memory system gets higher LLM-judge scores and produces longer explanations. What must we investigate?",
      "options": [
        "Whether verbosity or other confounds explain the score change, using suitable controls and human validation.",
        "Nothing: the score proves acquired artistic judgment."
      ],
      "answer": 0,
      "explanation": "Judge bias, extra hints, pretraining, information differences and evaluation design can explain apparent improvement."
    },
    {
      "id": "held-out-independence",
      "prompt": "After each test failure, the team tunes prompts against the same final test scenes. Is that set still an independent final evaluation?",
      "options": [
        "Yes, because weights did not change.",
        "No: development has adapted to the test set even without weight updates."
      ],
      "answer": 1,
      "explanation": "Repeated optimization against final test material compromises its independence. Separate development, configuration selection and held-out assessment."
    }
  ]
,
  sections: lesson31Sections
};
