import type { Lesson } from "./curriculum";
import { lesson33Sections } from "./lesson-3-3-sections";

export const lesson33: Lesson = {

  "phase_id": 3,
  "module_id": "3.3",
  "title": "Statistics and Reproducibility",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 60,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 3.3 — complete message supplied 2026-10-29",
    "sha256": "33587db5cc09a8b14eb5fc71d6209cf4ad67e2543830a9f42f4e1bcc0959c9db",
    "original_url": "/academy/lectures/3.3-supplied.txt",
    "review_notes": [
      "Full introduction, Parts 1–26, original comprehension exercise and final learning recap are preserved in order. Canonical position is Phase 3 lesson 3 / lesson 11 of 32 overall. The archive retains the supplied phase-relative Lesson 3 of 32 header. Lesson 3.2 was imported from its complete supplied source on 2026-11-03.",
      "Missing inline mathematical labels in Parts 5, 7, 10 and 20 are explicitly reconstructed and marked. Formulas are transcribed into readable notation for visual reading and speech. Part 6’s table becomes narrative rows. The normalized public archive retains the original damaged notation; it is not a byte-for-byte chat export.",
      "The n − 1 correction concerns unbiased sample variance under standard sampling assumptions, not unbiased standard deviation. The familiar SE formula and scene-wise bootstrap require independent sampling units or a justified design. Repeated calls or same-film scenes cannot automatically count as independent evidence.",
      "Part 6’s five-pair example has mean difference 0.8. Part 16’s separate ten-pair example has mean difference 0.65, sample SD about 0.151 and SE about 0.048. All values are hypothetical; no StoryTown model runs or improvement are claimed.",
      "The browser percentile bootstrap uses 10,000 resamples and sorted zero-based indices 250 and 9749, matching the supplied indexing convention. Its explicitly versioned LCG browser PRNG differs from Python random; equal seeds do not guarantee cross-language draws. Seeded resampling reproduces an analysis recipe, not hosted-model determinism.",
      "Bootstrap intervals have approximate coverage; tiny, dependent or unrepresentative samples can mislead. Constant observed differences yield a degenerate interval, not proof of zero population uncertainty. More resamples do not create more original observations. No cluster bootstrap, p-value, power analysis or Bayesian posterior is computed by the browser lab.",
      "The independent-test false-positive calculator assumes all nulls are true and each test has a valid 5% false-positive rate. Its result is not a posterior probability that one finding is false. Preregistration alone does not remove multiplicity; use an appropriate testing plan and independent confirmation.",
      "A p-value is not proof, an effect size or the probability that a hypothesis is true. The frequentist coverage statement differs from a Bayesian posterior statement. Confidence intervals do not fix confounding, sampling bias or an invalid artistic metric. One filmmaker can be appropriate for a within-director question but cannot establish cross-director generalization.",
      "The experiment dictionary uses a placeholder model identifier for a saved record, not a runtime model selection. Record the actual resolved provider/version when available; do not hardcode a model in feature calls. No new AI call, API key, backend, authentication or database is added.",
      "The ASA DOI was blocked on direct retrieval; bibliographic details were corroborated by publisher search metadata and the ASA’s own announcement. ACL, JMLR and Python links were checked directly. Philosophical connections remain limited framing; no invented specific Peirce citation or scientific claim is added."
    ]
  },
  "learning_objectives": [
    "Distinguish sample/population scope, across-scene variation and repeated-call variation.",
    "Calculate paired differences, sample SD, SE and a raw effect without treating them as causal proof.",
    "Interpret confidence intervals and p-values without confusing coverage, posterior probability and practical importance.",
    "Explain resampling with replacement, seeded reproducibility, dependence and pseudoreplication.",
    "Recognize multiplicity, specify an analysis in advance and preserve the scope of a confirmatory claim.",
    "Record a reproducible analysis recipe and design an independent replication."
  ],
  "prerequisites": [
    "Lesson 3.1 — Benchmarks and Evaluation Harnesses",
    "Lesson 3.2 — Baselines, Ablations, and Causal Attribution",
    "No installation, API key or GPU is needed for browser exercises"
  ],
  "vocabulary": [
    {
      "term": "Sample mean",
      "definition": "The arithmetic average of observed values; it need not represent the target population."
    },
    {
      "term": "Sample standard deviation",
      "definition": "Observed spread around a sample mean, using sample variance with denominator n − 1."
    },
    {
      "term": "Standard error",
      "definition": "An estimate of uncertainty in a statistic; s/√n for the mean under the relevant independent-sampling assumptions."
    },
    {
      "term": "Paired difference",
      "definition": "The outcome difference between conditions on the same experimental unit."
    },
    {
      "term": "Confidence interval",
      "definition": "An interval procedure with specified long-run coverage under its assumptions; not a posterior probability for a fixed parameter."
    },
    {
      "term": "p-value",
      "definition": "A tail probability for a specified statistic under a null model, not the probability that the hypothesis is true."
    },
    {
      "term": "Effect size",
      "definition": "The magnitude of a difference, on its original scale or standardized for a stated design."
    },
    {
      "term": "Percentile bootstrap",
      "definition": "Resampling units with replacement, computing a statistic and selecting empirical percentile endpoints."
    },
    {
      "term": "Pseudoreplication",
      "definition": "Treating correlated or nested observations as if they supplied independent replication for a broader claim."
    },
    {
      "term": "Multiplicity",
      "definition": "Extra false-discovery risk from testing or selecting among many analyses or configurations."
    },
    {
      "term": "Preregistration",
      "definition": "Specifying important hypotheses and methods before seeing results; exploratory findings still need honest labeling and confirmation."
    },
    {
      "term": "Replicability",
      "definition": "Consistent findings from a new independent experiment, using the distinction stated in this lesson."
    },
    {
      "term": "Fallibilism",
      "definition": "The philosophical view that knowledge can be supported while remaining open to correction."
    }
  ],
  "research_references": [
    {
      "title": "The ASA Statement on p-Values: Context, Process, and Purpose — Wasserstein and Lazar (2016)",
      "url": "https://doi.org/10.1080/00031305.2016.1154108",
      "verified": "2026-10-29",
      "note": "Interpretation and limits of p-values. Direct DOI retrieval was blocked; publisher search metadata and the ASA announcement corroborate the reference."
    },
    {
      "title": "ASA announcement and statement access",
      "url": "https://magazine.amstat.org/blog/2016/03/07/pvalue-mar16/",
      "verified": "2026-10-29",
      "note": "Official association announcement for the same statement, not a fourth independent research result."
    },
    {
      "title": "The Hitchhiker’s Guide to Testing Statistical Significance in Natural Language Processing — Dror et al. (2018)",
      "url": "https://aclanthology.org/P18-1128/",
      "verified": "2026-10-29",
      "note": "Choosing a test requires attention to tasks, metrics and experimental design. This lesson does not implement its complete testing protocol."
    },
    {
      "title": "Improving Reproducibility in Machine Learning Research — Pineau et al. (2021)",
      "url": "https://jmlr.org/papers/v22/20-303.html",
      "verified": "2026-10-29",
      "note": "A report from the NeurIPS 2019 Reproducibility Program. Re-running saved analyses and independently replicating a finding are distinct goals."
    }
  ],
  "software_requirements": [
    {
      "title": "Python statistics module",
      "url": "https://docs.python.org/3/library/statistics.html",
      "instructions": "Optional Python 3 standard library only. Check python3 --version (Windows: py --version). Save examples as paired_statistics.py and bootstrap_interval.py, then run python3 filename.py (Windows: py filename.py). No packages, model API or GPU needed."
    }
  ],
  "practical_exercises": [
    {
      "id": "paired-statistics",
      "title": "Inspect paired spread and precision",
      "environment": "Browser",
      "instructions": "Use the Part 16 lab. Calculate the supplied ten pairs, then make one memory score lower than baseline. Compare raw difference, sample SD, SE and individual failures.",
      "expected": "Initially mean 0.650, sample SD about 0.151, SE about 0.048 under independent-row assumptions. A negative case remains visible; no p-value or causal conclusion is produced.",
      "troubleshooting": "Use 2–40 JSON rows with unique IDs and numeric 0–10 scores. Missing or invalid data clears old results. IDs do not prove independence; project/rater dependencies need a suitable design."
    },
    {
      "id": "bootstrap-recipe",
      "title": "Resample and export the analysis recipe",
      "environment": "Browser",
      "instructions": "After calculating the pairs, build 10,000 bootstrap resamples. Inspect repeated IDs in the first sample; repeat with the same seed, then change it. Export the recipe. Try constant differences for every row.",
      "expected": "Same browser data and seed reproduce the browser draws. Resampling is with replacement. Constant observed differences collapse the interval but do not establish zero population uncertainty.",
      "troubleshooting": "The PRNG differs from Python. Percentile coverage is approximate; this lab does not account for clusters or estimate a Bayesian probability. More resamples cannot correct biased sampling."
    },
    {
      "id": "multiple-comparisons",
      "title": "See how independent false-alarm opportunities accumulate",
      "environment": "Browser",
      "instructions": "In Part 11, compare one test with twenty tests at a valid 5% false-positive rate under all true independent nulls.",
      "expected": "5% for one test and about 64.2% for twenty. This is an at-least-one probability under assumptions, not the probability a particular hypothesis is false.",
      "troubleshooting": "Dependent tests or a different error rate change the calculation. Preregistration alone is not a multiple-testing correction."
    },
    {
      "id": "python-paired",
      "title": "Run the supplied paired-statistics program",
      "environment": "Local Python",
      "instructions": "Save as paired_statistics.py and run with Python 3. Preserve paired scene order and examine the list lengths before using zip.",
      "expected": "Mean improvement 0.65, standard deviation 0.151, standard error 0.048, rounded as in the code.",
      "troubleshooting": "statistics.stdev needs at least two observations. Python zip truncates unequal lists silently; a real harness should reject missing/unmatched cases. The browser requires aligned IDs.",
      "code": "import statistics\nimport math\nbaseline = [\n    6.0, 7.0, 6.5, 7.5, 6.0,\n    7.0, 6.5, 7.0, 6.0, 7.5\n]\nmemory = [\n    6.8, 7.5, 7.0, 8.0, 6.7,\n    7.8, 7.2, 7.6, 6.9, 8.0\n]\ndifferences = [\n    m - b\n    for m, b in zip(memory, baseline)\n]\nmean_difference = statistics.mean(\n    differences\n)\nstd_difference = statistics.stdev(\n    differences\n)\nn = len(differences)\nstandard_error = (\n    std_difference / math.sqrt(n)\n)\nprint(\n    \"Mean improvement:\",\n    round(mean_difference, 3)\n)\nprint(\n    \"Standard deviation:\",\n    round(std_difference, 3)\n)\nprint(\n    \"Standard error:\",\n    round(standard_error, 3)\n)"
    },
    {
      "id": "python-bootstrap",
      "title": "Run the supplied percentile bootstrap",
      "environment": "Local Python",
      "instructions": "Save as bootstrap_interval.py and run with Python 3. Repeat with seed 42, then another seed. Keep all observed differences, including any negative cases in your own future data.",
      "expected": "A percentile interval around 0.56–0.74 for the supplied toy data; exact draws depend on the Python implementation. Re-running in the same environment reproduces them.",
      "troubleshooting": "This is not a formal hypothesis test or a cluster bootstrap. Preserve the with-replacement sampling and sorted endpoint convention. Record the environment and analysis code.",
      "code": "import random\nimport statistics\ndifferences = [\n    0.8, 0.5, 0.5, 0.5, 0.7,\n    0.8, 0.7, 0.6, 0.9, 0.5\n]\nrandom.seed(42)\nbootstrap_means = []\nfor _ in range(10000):\n    sample = random.choices(\n        differences,\n        k=len(differences)\n    )\n    bootstrap_means.append(\n        statistics.mean(sample)\n    )\nbootstrap_means.sort()\nlower = bootstrap_means[250]\nupper = bootstrap_means[9749]\nprint(\n    \"Approximate 95% interval:\",\n    round(lower, 3),\n    round(upper, 3)\n)"
    },
    {
      "id": "redesign-statistical-claim",
      "title": "Redesign the one-screenplay experiment",
      "environment": "Browser",
      "instructions": "Answer Part 26 in your notebook. Define the target population and sampling unit, appropriate filmmaker/project variation, matched prompts and budgets, paired observations, dependency handling, a preregistered primary outcome and an independent replication.",
      "expected": "A narrower, testable claim that separates memory from extra instructions and statistical evidence from causal proof. One rater is a scope limitation for cross-director claims, not automatically invalid for within-director research.",
      "troubleshooting": "No single correct artistic answer or automatic grade. Save/extract your notes; pilot effect estimates are uncertain and should not justify an unrealistically optimistic power calculation."
    }
  ],
  "comprehension_tests": [
    {
      "id": "sd-vs-se",
      "prompt": "What distinguishes SD from SE in this paired example?",
      "options": [
        "SD describes spread of observed differences; SE estimates uncertainty in their mean under the sampling assumptions.",
        "They are two names for the same quantity."
      ],
      "answer": 0,
      "explanation": "Do not count repeated or correlated rows as independent scenes just to reduce the nominal SE."
    },
    {
      "id": "p-value-limit",
      "prompt": "Does p = 0.01 prove that memory caused a useful gain in filmmaking intelligence?",
      "options": [
        "Yes, by definition.",
        "No. Model assumptions, design, effect size, confounding and the scope of the claim still matter."
      ],
      "answer": 1,
      "explanation": "A p-value is a null-model tail probability, not proof, practical importance or causal identification."
    },
    {
      "id": "seed-reproducibility",
      "prompt": "A fixed seed reproduces the browser bootstrap. What does that establish?",
      "options": [
        "The hosted language model must now be deterministic.",
        "The sample is representative of all films.",
        "That seeded analysis recipe can be rerun in the stated implementation, not that the original model run or population claim is reproduced."
      ],
      "answer": 2,
      "explanation": "Seeds, model versions and saved outputs serve different roles. Independent replication requires new evidence."
    }
  ]
,
  sections: lesson33Sections
};
