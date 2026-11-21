import type { Lesson } from "./curriculum";
import { lesson32Sections } from "./lesson-3-2-sections";
export const lesson32: Lesson = {
  "phase_id": 3,
  "module_id": "3.2",
  "title": "Baselines, Ablations, and Causal Attribution",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 55,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 3.2 — complete message supplied 2026-11-03",
    "sha256": "34ad3c924c01ec5dd8d37965fb45896c20dde5b909193aca2ad28e10bbcfe151",
    "original_url": "/academy/lectures/3.2-supplied.txt",
    "review_notes": [
      "Introduction, Parts 1–24 and closing are preserved in order. The normalized archive removes invisible citation artifacts; the reading version adds code fences, readable equations and table rows for narration. It is not a byte-for-byte chat export.",
      "Canonical position is Phase 3 lesson 2 / lesson 10 of 32 overall. The supplied Lesson 2 of 32 header remains in the archive. This completes the previously missing source import; draft status does not imply editorial approval or production deployment.",
      "Part 7 explicitly restores missing Y11, Y10, Y01 and Y00 labels. The archive retains the omissions. Factorial interaction is scale-dependent and requires uncertainty analysis; conditional effects at fixed factor levels are not automatically factorial main effects.",
      "The laboratories calculate fictional condition means and a two-dimensional quality/cost frontier. They do not call models, conduct evaluations, estimate uncertainty or establish a causal mechanism. All supplied costs and scores are hypothetical, not current provider prices.",
      "Comparing Version B against C changes both the director’s brain and critic. Test the same full configuration with only the critic disabled; retain paired scenes, prompts, model, budgets and blinded evaluators. Inspect unconventional-scene subgroups without silently replacing a preregistered primary outcome.",
      "A software replay approximates controlled comparisons, not simultaneous observation of both potential outcomes for the identical event. Stochastic generation, history, interference and provider changes still need control. Removing a component measures the effect under that configuration, not a universal independent contribution.",
      "Relevant, irrelevant and shuffled memories can differ in usefulness or harmful contradictions. A token-matched control is informative but does not automatically isolate memory semantics or the precise internal mechanism. Total system effect and mediation are distinct questions.",
      "The original Harvard book link redirects to an author profile. Resources include the verified current author book page. Lipton/Steinhardt is a 2018 arXiv preprint; the supplied 2019 citation is preserved. Hume was introduced in Lesson 2.4; the earlier-lesson wording is retained from the originating conversation.",
      "No scientific results for StoryTown are claimed. References and Python resource checked 2026-11-03; source code executed locally. Philosophical connections are analogies, not substitutes for controlled causal inference."
    ]
  },
  "learning_objectives": [
    "Choose baselines that separate model capability, structured context and directing memory.",
    "Distinguish total intervention effects, alternative explanations and internal interpretability.",
    "Calculate a two-factor interaction and conditional effects without assuming statistical reliability.",
    "Design critic-only ablations with paired scenes, randomization, blinding and appropriate controls.",
    "Compare quality and cost while preserving subgroups, reliability and artistic intent."
  ],
  "prerequisites": [
    "Lesson 3.1 — Benchmarks and Evaluation Harnesses",
    "Lesson 2.4 — Continual Learning and Transfer"
  ],
  "vocabulary": [
    {
      "term": "Baseline",
      "definition": "A specified reference condition used to interpret another condition’s performance."
    },
    {
      "term": "Counterfactual",
      "definition": "The outcome that would have occurred under a different intervention."
    },
    {
      "term": "Ablation",
      "definition": "Removing or disabling a component to measure its contribution under the tested configuration."
    },
    {
      "term": "Factorial interaction",
      "definition": "A difference of conditional effects; in a two-factor design, Y11 − Y10 − Y01 + Y00 on the chosen outcome scale."
    },
    {
      "term": "Confounding",
      "definition": "Uncontrolled differences that mix the proposed cause with alternative explanations."
    },
    {
      "term": "Negative control",
      "definition": "A carefully chosen condition expected not to produce the target effect, used to reveal alternative explanations."
    },
    {
      "term": "Blinding",
      "definition": "Hiding condition identities or expectations from evaluators to reduce bias."
    },
    {
      "term": "Dominance",
      "definition": "At least as good on all included criteria and strictly better on at least one; this depends on which criteria are included."
    }
  ],
  "research_references": [
    {
      "title": "Causality — Judea Pearl (second edition)",
      "url": "https://www.cambridge.org/core/books/causality/B0046844FAE10CBF274D4ACBDAEB5F5B",
      "note": "Publisher reference for interventions, causal models and counterfactuals; not evidence for any particular StoryTown architecture.",
      "verified": "2026-11-03"
    },
    {
      "title": "Causal Inference: What If — Hernán and Robins (2020)",
      "url": "https://miguelhernan.org/whatifbook",
      "note": "Current author book page, replacing the redirected Harvard resource in the resource list. The original lecture link is preserved in the transcript.",
      "verified": "2026-11-03"
    },
    {
      "title": "Troubling Trends in Machine Learning Scholarship — Lipton and Steinhardt",
      "url": "https://arxiv.org/abs/1807.03341",
      "note": "2018 arXiv preprint. The lecture cites 2019. Examines unsupported claims and research explanation practices; no StoryTown experiment is reproduced.",
      "verified": "2026-11-03"
    }
  ],
  "software_requirements": [
    {
      "title": "Python tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional Python 3 only; no packages, API key or GPU. Check python3 --version (Windows: py --version), save the complete example as lesson_3_2.py, then run python3 lesson_3_2.py (Windows: py lesson_3_2.py). Browser laboratories require no installation."
    }
  ],
  "practical_exercises": [
    {
      "id": "factorial",
      "title": "Compute conditional effects and interaction",
      "environment": "Browser",
      "instructions": "Use Part 7’s four sliders. Start at 60, 68, 72, 86. Then set the combined condition to 80.",
      "expected": "Initial memory effects: 8 without brain, 14 with brain. Brain effects: 12 without memory, 18 with memory. Additive prediction 80; interaction 6, then 0.",
      "troubleshooting": "These are fictional means. Zero arithmetic interaction does not establish the absence of an interaction in the population."
    },
    {
      "id": "frontier",
      "title": "Compare the supplied quality/cost tradeoff",
      "environment": "Browser",
      "instructions": "In Part 18, compare A, B and C, then reduce C’s quality to 7.7 and compare again.",
      "expected": "Initially none dominates another. At C = 7.7, B dominates C on the two included criteria.",
      "troubleshooting": "A higher quality score alone does not settle deployment or prove greater intelligence; cost values are hypothetical."
    },
    {
      "id": "run-ablation",
      "title": "Run the supplied ablation summary",
      "environment": "Local Python",
      "instructions": "Run the unchanged Part 19 Python. Compare each mean to baseline.",
      "expected": "Means: baseline 6.50; memory 7.08; director_brain 7.30; combined 7.96. Improvements: 0, 0.58, 0.80, 1.46.",
      "troubleshooting": "The script averages hypothetical numbers; it does not run models or test significance.",
      "code": "results = {\n    \"baseline\": [\n        6.0, 6.5, 7.0, 6.2, 6.8\n    ],\n    \"memory\": [\n        6.8, 7.1, 7.4, 6.9, 7.2\n    ],\n    \"director_brain\": [\n        7.0, 7.3, 7.6, 7.1, 7.5\n    ],\n    \"combined\": [\n        7.8, 8.0, 8.2, 7.7, 8.1\n    ]\n}\ndef mean(values):\n    return sum(values) / len(values)\naverages = {\n    name: mean(scores)\n    for name, scores in results.items()\n}\nfor name, score in averages.items():\n    print(name, round(score, 2))\nbaseline = averages[\"baseline\"]\nfor name, score in averages.items():\n    improvement = score - baseline\n    print(\n        name,\n        \"improvement:\",\n        round(improvement, 2)\n    )"
    },
    {
      "id": "critic-only",
      "title": "Answer the original Part 24 exercise",
      "environment": "Browser",
      "instructions": "Design a matched full-system comparison with only the critic enabled or disabled. Preserve held-out scenes and define an unconventional-art subcategory before examining confirmatory results.",
      "expected": "A causal comparison for the critic under the tested configuration; uncertainty, cost, latency, constraint failures and per-category effects reported separately.",
      "troubleshooting": "B versus C changes two components. A small aggregate gain can conceal harm to unconventional scenes or evaluator conformity; inspect metric validity rather than declaring either condition universally best."
    }
  ],
  "comprehension_tests": [
    {
      "id": "interaction",
      "prompt": "With scores 60, 68, 72 and 86, what is the interaction on this scale?",
      "options": [
        "6 points; uncertainty still needs evaluation.",
        "26 points proves synergy.",
        "0 because effects must add."
      ],
      "answer": 0,
      "explanation": "86 − 68 − 72 + 60 = 6. This arithmetic does not establish a statistically reliable interaction."
    },
    {
      "id": "critic",
      "prompt": "How do you isolate the critic’s contribution?",
      "options": [
        "Compare no memory against all three components.",
        "Hold the rest of the full system fixed and disable only the critic."
      ],
      "answer": 1,
      "explanation": "A matched critic-only ablation measures its effect under that full configuration; other configurations may yield different effects."
    },
    {
      "id": "dominance",
      "prompt": "B is cheaper and has lower quality than C. Is C dominated by B?",
      "options": [
        "Yes, cheaper always dominates.",
        "No, each has an advantage on the included criteria."
      ],
      "answer": 1,
      "explanation": "Dominance requires equal or better quality AND equal or lower cost, with at least one strict advantage."
    }
  ],
  sections: lesson32Sections
};
