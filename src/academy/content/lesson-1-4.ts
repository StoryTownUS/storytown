import type { Lesson } from "./curriculum";
import { lesson14Sections } from "./lesson-1-4-sections";

export const lesson14: Lesson = {
  "phase_id": 1,
  "module_id": "1.4",
  "title": "Agent Architectures and Operational Reliability",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 40,
  "listening_duration": "20–25 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 1.4 — complete message supplied 2026-10-23",
    "sha256": "7f5958a086771bfc5a904810948a1fb1e2b196558ec68cf601e76a866f099977",
    "original_url": "/academy/lectures/1.4-supplied.txt",
    "review_notes": [
"A supplementary deterministic interactive lab was added with this update. Its exercise completion is saved under this module ID. It makes no model calls and executes no submitted code.",
      "All supplied prose, Parts 1–13, Phase 1 takeaway and final question are preserved in order. Code spacing/fences and invisible link artifacts are normalized. The archive is a normalized transcript, not a byte-for-byte chat export. Objectives, vocabulary, exercises and selectable quiz options are supplementary; answer explanations preserve the supplied answers.",
      "Part 3's transition dictionary describes permissions but does not enforce them by itself. Application code must validate transitions and bind approval to the authorized person, proposal and source version. Idempotency requires supported deduplication and outcome tracking; merely attaching a unique ID is insufficient.",
      "Part 10 bounds the number of returned invalid candidates, not wall time, API cost or a hung call. It checks only key presence, propagates exceptions and does not feed validation errors back to the generator. These are teaching limitations, not a production reliability implementation. The local exercise adds deterministic generators and print calls; no model is used.",
      "Observability means deliberately instrumenting execution; traces are not automatically complete or causal proof. Record relevant versions and outcomes with appropriate retention/access controls, and never log credentials or unnecessary private content. No production observability service is added by this lesson.",
      "The example's operational state, stored feedback and active model context are different representations. None of the examples changes model weights. External memory can support system-level learning; attribution requires controlled evaluation rather than assuming learning always requires weight updates.",
      "AgentBench is a benchmark of interaction, not evidence of filmmaking performance. The 92/100 completion and 15 blocked modifications are hypothetical examples from the lecture, not measured StoryTown results."
    ]
  },
  "learning_objectives": [
    "Compare reactive, plan-and-execute, iterative and hierarchical patterns.",
    "Separate creative quality, action selection, application enforcement and tool execution.",
    "Explain state transitions, bounded retries, timeouts and unknown outcomes.",
    "Place filmmaker approval according to consequences and distinguish ambiguity from failure.",
    "Specify observable traces and metrics that support mechanism attribution."
  ],
  "prerequisites": [
    "Lesson 1.3 — Agent Frameworks and Multi-Agent Systems",
    "No model account, framework install or GPU needed"
  ],
  "vocabulary": [
    {
      "term": "State machine",
      "definition": "Explicit states and permitted transitions, enforced by application logic."
    },
    {
      "term": "Termination condition",
      "definition": "A rule that stops execution on completion, budget exhaustion or lack of progress."
    },
    {
      "term": "Bounded execution",
      "definition": "Execution constrained by explicit limits. An attempt count alone does not impose a wall-time or cost limit."
    },
    {
      "term": "Idempotency",
      "definition": "Repeating an operation has the same intended effect as applying it once, requiring appropriate implementation."
    },
    {
      "term": "Timeout",
      "definition": "A waiting limit; it does not by itself cancel the remote operation or prove failure."
    },
    {
      "term": "Unknown outcome",
      "definition": "An operation may have succeeded even though its response was lost; reconcile status before repeating consequential effects."
    },
    {
      "term": "Interpretive uncertainty",
      "definition": "Ambiguity in meaning or judgment, distinct from a failed software operation."
    },
    {
      "term": "Human-in-the-loop",
      "definition": "Human input placed at meaningful decision points, including approval and correction."
    },
    {
      "term": "Observability",
      "definition": "Instrumentation that provides evidence of system behavior through traces, state transitions, results and errors."
    },
    {
      "term": "Operational reliability",
      "definition": "Correct execution and preservation of constraints, measured separately from creative recommendation quality."
    }
  ],
  "research_references": [
    {
      "title": "AgentBench: Evaluating LLMs as Agents — Liu et al.",
      "url": "https://arxiv.org/abs/2308.03688",
      "verified": "2026-10-23",
      "note": "Read to inspect interactive task definitions, success criteria and failure modes. Not a benchmark of StoryTown's creative judgment; no paper scores are reproduced here."
    }
  ],
  "software_requirements": [
    {
      "title": "Python 3 tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional local exercise only. Check python3 --version (Windows: py --version). No pip dependencies, API calls or GPU needed; browser reading activities require no installation."
    }
  ],
  "practical_exercises": [
{
  "id": "mechanism-lab",
  "title": "Change JSON and retry limits",
  "environment": "Browser",
  "instructions": "Edit the candidate JSON in the interactive lab, choose a retry limit and run it. Add the missing movement field, then try null values to inspect the limits of presence-only validation.",
  "expected": "The fixed candidate is retried up to the chosen limit. Valid field presence stops early; null values still pass the toy check.",
  "troubleshooting": "Only JSON data is parsed; arbitrary Python or JavaScript is never executed. Use an object; reset the candidate if JSON parsing fails."
},
    {
      "id": "trace-retries",
      "title": "Predict success and exhaustion",
      "environment": "Browser",
      "instructions": "Read Part 10 without running code. Predict an always-invalid generator and one that returns framing and movement on attempt two. Explain which failures the code does not catch. Use your notebook.",
      "expected": "Always-invalid candidates stop after three attempts. A valid second candidate returns attempts: 2. Exceptions and hung calls are not handled.",
      "troubleshooting": "This is a reading exercise, not Python execution in the browser or on a server. Field presence does not establish valid values."
    },
    {
      "id": "local-retries",
      "title": "Run deterministic retry examples locally",
      "environment": "Local Python",
      "instructions": "Save this code as retries.py and run python3 retries.py (Windows: py retries.py). Python 3 is the only prerequisite. The generators and print calls after the supplied functions are added demonstrations; they make no AI calls.",
      "expected": "First output: success False and Maximum attempts reached. Second output: success True with a medium/static shot and attempts 2.",
      "troubleshooting": "Copy the whole block and preserve indentation. For exceptions, this teaching function deliberately propagates the error; it does not recover. If Python is unavailable, use the reading exercise.",
      "code": "def validate_shot(shot):\n    if \"framing\" not in shot:\n        return False, \"Missing framing\"\n    if \"movement\" not in shot:\n        return False, \"Missing movement\"\n    return True, \"Valid\"\n\ndef process_shot(generator, max_attempts=3):\n    for attempt in range(max_attempts):\n        shot = generator()\n        valid, message = validate_shot(shot)\n        if valid:\n            return {\n                \"success\": True,\n                \"shot\": shot,\n                \"attempts\": attempt + 1\n            }\n    return {\n        \"success\": False,\n        \"error\": \"Maximum attempts reached\"\n    }\n\n# Supplementary deterministic demonstrations (no AI).\nprint(process_shot(lambda: {}))\ncandidates = iter([{}, {\"framing\": \"medium\", \"movement\": \"static\"}])\nprint(process_shot(lambda: next(candidates)))\n"
    },
    {
      "id": "approval-state",
      "title": "Inspect an approval boundary",
      "environment": "Browser",
      "instructions": "Read Part 3 and write the path proposed → awaiting_approval → approved → applied. Identify why rejected → applied must fail and what proposal/version the approval must bind to. This is a notebook design activity.",
      "expected": "The transition table is data; enforcement needs code, authorization and version checks. A rejected proposal needs a new authorized proposal path.",
      "troubleshooting": "Do not mistake the existence of a transition dictionary for working approval enforcement."
    },
    {
      "id": "attribution-study",
      "title": "Answer the Phase 1 research question",
      "environment": "Browser",
      "instructions": "Use the final question to design a comparison with frozen prompts, tools and model versions. Record memory conditions, held-out scenes, retry/authorization metrics and a blinded creative-quality rubric. Explain how operational improvement could confound creative improvement.",
      "expected": "A controlled study plan that identifies what changed, where it is represented, what persisted and whether behavior transfers. This reflection is ungraded.",
      "troubleshooting": "Do not present hypothetical scores as measured outcomes. No real project edits or generation requests are performed."
    }
  ],
  "comprehension_tests": [
    {
      "id": "quality-vs-reliability",
      "prompt": "An excellent recommendation accidentally overwrites the original shot. Was the system operationally successful?",
      "options": [
        "No: creative quality and operational reliability must be assessed separately.",
        "Yes: a good recommendation outweighs the overwrite."
      ],
      "answer": 0,
      "explanation": "Not operationally. The creative recommendation may have been good, but the system failed to preserve the project correctly. Creative quality and operational reliability must be evaluated separately."
    },
    {
      "id": "timeout-duplicate",
      "prompt": "After a video request times out, why can immediately submitting it again be harmful?",
      "options": [
        "A timeout always cancels the original request.",
        "The original may still run or have completed, creating duplicates and extra costs."
      ],
      "answer": 1,
      "explanation": "The original request may still be running or may already have completed. Retrying without checking could create duplicate generations and unnecessary costs."
    },
    {
      "id": "ambiguity-vs-error",
      "prompt": "The agent cannot tell whether a character's smile means sarcasm or denial. Is this necessarily a technical error?",
      "options": [
        "Yes: every ambiguous interpretation is a malfunction.",
        "No: it is interpretive uncertainty; preserve alternatives or seek context."
      ],
      "answer": 1,
      "explanation": "No. This is interpretive uncertainty, not necessarily an operational failure. The agent may need to preserve alternative interpretations, seek additional context, or ask the filmmaker."
    }
  ],
  sections: lesson14Sections
};

