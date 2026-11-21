import type { Lesson } from "./curriculum";
import { lesson13Sections } from "./lesson-1-3-sections";
import { oneAdSections } from "./one-ad-supplement";

export const lesson13: Lesson = {

  "phase_id": 1,
  "module_id": "1.3",
  "title": "Agent Frameworks and Multi-Agent Systems",
  "status": "draft",
  "version": "1.2.0-imported-supplement",
  "estimated_duration": 55,
  "listening_duration": "Main lecture: 20–25 minutes (earlier supplied estimate); supplement adds unmeasured listening time",
  "source": {
    "filename": "Lesson 1.3 — complete message supplied 2026-10-23",
    "sha256": "224e24d6eccd69f74648825ea5484bde381361d6e370c76c445aab793a6c0827",
    "original_url": "/academy/lectures/1.3-supplied.txt",
    "review_notes": [
      "A supplementary deterministic interactive lab was added with this update. Its exercise completion is saved under this module ID. It makes no model calls and executes no submitted code.",
      "The complete single-message lesson supplied on 2026-10-23 supersedes the earlier two-part import. All 13 parts and the final takeaway are preserved in supplied order. Part 3 now includes architectures A, B and C; the earlier missing-tab note no longer applies.",
      "The archive is a normalized transcript, not a byte-for-byte export: conversational preamble and invisible link artifacts are omitted, and code fences and spacing are repaired. Narrative wording is preserved. The supplied complete version omits the earlier Architecture introduction; it is not carried forward.",
      "Resource review (checked 2026-10-22): the AutoGen repository states that it is archived and no longer maintained by Microsoft, and directs new projects to Microsoft Agent Framework. The historical paper remains valid. This update is kept separate from the supplied lecture wording; carry it back to the phone lecture.",
      "Reading, narration and text export use the same sections. Objectives, vocabulary, practice instructions and selectable quiz options are supplementary teaching aids. The three quiz explanations preserve the supplied answers. The final creative preference question is an ungraded notebook reflection.",
      "Scientific clarification: the example changes application state and orchestration, not model weights. Shared state lives outside inference until selected fields enter active context. Context selection is not an access-control boundary; application code must enforce ownership and approval. A confidence label is not a calibrated uncertainty estimate.",
      "The full architectural discussion supplied 2026-10-29 is appended as a named Lesson 1.3 supplement, not a replacement lecture or a 33rd module. Its separate archive is linked in the supplement source section; the fingerprint is fffef728ad73b634bf2b38a0dd3834a053e4066e919b8a9f95d6acafe1be4a5a. Main lecture prose and archive fingerprint remain unchanged.",
      "The original text diagram and three-column comparison are converted into an accessible outline and teaching cards for narration. The supplied archive preserves their original layout. Read, narration and text download include all supplemental narrative sections.",
      "This discussion proposes domain boundaries and interface names; it is not an audited inventory of existing production endpoints. The AD analogy does not claim to reproduce every responsibility of a real film-production assistant director. Coverage terminology is preserved as supplied.",
      "The permission lab changes only fictional in-page state. Its learner-controlled approval button is not authentication or a production security boundary. Real authority checks must live in trusted code, bind project/scene/proposal versions, and validate each write; context restriction alone is insufficient.",
      "The proposed specialist-memory question remains open and ungraded. Central shared records need scope, provenance, authority and access control; shared storage does not place all data in every model context. No claim of parameter updates, measured learning or superior multi-agent performance is made.",
      "The sentence about having studied ablations belongs to the supplied discussion context. Lesson 3.2 was imported as a complete draft on 2026-11-03. The new total study-time estimate is 55 minutes, not a measured recording."
    ]
  },
  "learning_objectives": [
    "Distinguish a single agent, a staged workflow, and multiple agents sharing or using different models.",
    "Explain what a framework coordinates and where shared state lives.",
    "Trace an upstream interpretation error through structured messages and downstream decisions.",
    "Design a comparison that controls information, tools, prompts and computational budget.",
    "Preserve filmmaker authority and identify architectural gains without assuming weight changes.",
    "Separate one conversational identity, domain services, autonomous agents and trusted application permissions."
  ],
  "prerequisites": [
    "Lesson 1.2 — Tool Use, Function Calling, and Structured State",
    "No framework installation, model account or GPU needed"
  ],
  "vocabulary": [
    {
      "term": "Orchestration",
      "definition": "Application logic that coordinates operations, state transitions, tool execution and stopping conditions."
    },
    {
      "term": "Agent framework",
      "definition": "Reusable software for managing model calls, tools, execution and state; it is not a foundation model."
    },
    {
      "term": "Multi-agent system",
      "definition": "Operationally distinct decision-making components with potentially different instructions, tools and context, which can share model parameters."
    },
    {
      "term": "Shared state",
      "definition": "Application-owned data; selected fields can be copied into a model's active context. Persistence requires an explicit storage mechanism."
    },
    {
      "term": "Provenance",
      "definition": "A record of the source versions, inputs and operations that produced an output."
    },
    {
      "term": "Error propagation",
      "definition": "An upstream mistake influences later operations, even when their outputs remain internally coherent."
    },
    {
      "term": "Ablation",
      "definition": "A controlled change or removal of a component to study its contribution."
    },
    {
      "term": "Least privilege",
      "definition": "Give a component only the authority needed for its work, enforced by trusted software rather than role instructions."
    },
    {
      "term": "Bounded LLM service",
      "definition": "A constrained model task with defined inputs/outputs; it need not select tools or run an autonomous loop."
    },
    {
      "term": "Distributed cognition",
      "definition": "A research perspective on cognitive systems involving people, tools and representations; the software comparison here is a limited organizational analogy."
    }
  ],
  "research_references": [
    {
      "title": "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation — Wu et al. (2023)",
      "url": "https://arxiv.org/abs/2308.08155",
      "note": "Read as research on communication and coordination. The toy workflow is not a reproduction of the paper. The framework repository is now archived.",
      "verified": "2026-10-22"
    },
    {
      "title": "The Protection of Information in Computer Systems — Saltzer and Schroeder (1975)",
      "url": "https://web.mit.edu/Saltzer/www/publications/protection/Basic.html",
      "verified": "2026-10-29",
      "note": "Primary discussion of least privilege, fail-safe defaults and complete mediation. A browser teaching guard is not a production security implementation."
    },
    {
      "title": "Cognition in the Wild — Edwin Hutchins (1995)",
      "url": "https://mitpress.mit.edu/9780262581462/cognition-in-the-wild/",
      "verified": "2026-10-29",
      "note": "Distributed cognition and system-level analysis. Publisher lists the 1995 hardcover and 1996 paperback. This does not prove that software has human-like collective cognition."
    }
  ],
  "software_requirements": [
    {
      "title": "LangGraph documentation",
      "url": "https://docs.langchain.com/oss/python/langgraph/overview",
      "instructions": "Optional reading about stateful orchestration, persistence and approval interruptions. No installation required for this lesson."
    },
    {
      "title": "AutoGen repository — historical reference",
      "url": "https://github.com/microsoft/autogen",
      "instructions": "Archived and no longer maintained by Microsoft according to its README, checked 2026-10-22. Follow its successor link for new projects; no AutoGen installation is required."
    },
    {
      "title": "CrewAI documentation",
      "url": "https://docs.crewai.com/",
      "instructions": "Optional reading about agents, crews and flows. No installation required."
    }
  ],
  "practical_exercises": [
    {
      "id": "mechanism-lab",
      "title": "Step through the interpretation workflow",
      "environment": "Browser",
      "instructions": "Use the interactive lab. Run each stage with the correct interpretation, then inject the betrayal error and repeat. Locate where the error first enters and whether continuity detects it.",
      "expected": "Downstream outputs can remain coherent while the source interpretation is wrong. No model or real project runs.",
      "troubleshooting": "Restart returns to the fixed fictional source. The displayed recommendations are deterministic illustrations."
    },
    {
      "id": "trace-workflow",
      "title": "Trace the workflow without running code",
      "environment": "Browser",
      "instructions": "Read Part 11 and write the order of function calls in your notebook. Identify which returned fields actually depend on the screenplay. Browser activity: reading and notes only; it does not execute Python.",
      "expected": "analyze_scene → propose_shots → check_continuity. All outputs are predetermined; changing the screenplay does not change them.",
      "troubleshooting": "The always-true continuity result is a stub, not evidence that a shot sequence edits correctly."
    },
    {
      "id": "run-workflow",
      "title": "Run the supplied deterministic workflow locally",
      "environment": "Local Python",
      "instructions": "Prerequisite: Python 3 (check python3 --version; on Windows try py --version). Save the code below as workflow.py and run python3 workflow.py (Windows: py workflow.py). The final print is an added invocation so the supplied function definitions produce visible output. No pip packages, API keys or GPU needed.",
      "expected": "A dictionary containing delayed betrayal, turning point beat_07, three frames wide/medium/close_up, and continuity {'valid': True, 'issues': []}.",
      "troubleshooting": "If Python is unavailable, use the browser reading exercise. If nothing prints, include the final print line. Preserve indentation. Try a different screenplay: output stays the same because this is a stub.",
      "code": "def analyze_scene(screenplay):\n    return {\n        \"dramatic_intention\": \"delayed betrayal\",\n        \"turning_point\": \"beat_07\"\n    }\n\ndef propose_shots(analysis):\n    return [\n        {\"shot\": 1, \"framing\": \"wide\"},\n        {\"shot\": 2, \"framing\": \"medium\"},\n        {\"shot\": 3, \"framing\": \"close_up\"}\n    ]\n\ndef check_continuity(shots):\n    return {\n        \"valid\": True,\n        \"issues\": []\n    }\n\ndef run_workflow(screenplay):\n    analysis = analyze_scene(screenplay)\n    shots = propose_shots(analysis)\n    continuity = check_continuity(shots)\n    return {\n        \"analysis\": analysis,\n        \"shots\": shots,\n        \"continuity\": continuity\n    }\n\nprint(run_workflow(\"A restaurant scene\"))\n"
    },
    {
      "id": "design-comparison",
      "title": "Design a StoryTown architecture comparison",
      "environment": "Browser",
      "instructions": "In your notebook, describe versions A, B and C from Part 10. Hold scene versions, directing intentions and available tools constant; specify token/call budgets, latency, cost and a blinded creative-quality rubric. Record whether evidence would distinguish decomposition from agent interaction. This is a study design, not an actual model run.",
      "expected": "A comparison plan with controlled inputs, repeated trials and measured outcomes; no claim that one architecture has already won.",
      "troubleshooting": "Equal call counts alone do not equal equal compute: track tokens and model settings too. Do not fabricate scores."
    },
    {
      "id": "director-authority",
      "title": "Answer the final directing question",
      "environment": "Browser",
      "instructions": "Use the notebook to answer the lecture's final question: debate to one recommendation, or see different perspectives and decide? Explain your preference and where application-enforced approval belongs.",
      "expected": "A reasoned creative preference, not a graded right answer; the filmmaker's approval is distinct from agent consensus.",
      "troubleshooting": "Save locally and export your progress and notes from the dashboard for a portable backup."
    },
    {
      "id": "domain-permissions",
      "title": "Delegate without granting every tool",
      "environment": "Browser",
      "instructions": "Use the supplement permission lab. Request a Coverage proposal; attempt to commit before approval; simulate approval of that exact proposal; commit. Then try a screenplay rewrite, a different project, and a proposal made stale by another scene edit.",
      "expected": "Proposals leave coverage unchanged. Only an approved, current proposal passes the toy commit path. Out-of-domain and cross-project requests remain blocked; scene changes require a fresh review.",
      "troubleshooting": "This uses fictional, session-only state. The approval control is an educational simulation; it grants no real authorization. Reset the example or save observations in your notebook."
    },
    {
      "id": "specialist-memory-question",
      "title": "Investigate ownership of specialist experience",
      "environment": "Browser",
      "instructions": "Answer the supplement’s final question in your notebook. Compare shared authoritative project state, scoped specialist episodes and cross-domain abstractions. Identify the scope, evidence, access rules and revision mechanism each would need.",
      "expected": "A reasoned architectural hypothesis and a proposed comparison; not a universally correct memory topology.",
      "troubleshooting": "Do not equate storing a specialist note with modifying model weights. Compare useful transfer, contradictions, cost and failures before claiming a design is better."
    }
  ],
  "comprehension_tests": [
    {
      "id": "shared-parameters",
      "prompt": "If three agents share one model but have different instructions and tools, are they independently trained intelligences?",
      "options": [
        "Yes: the role names create independently trained models.",
        "No: they can be operationally distinct while sharing model parameters."
      ],
      "answer": 1,
      "explanation": "No. They are three operationally distinct agents that may share the same underlying model parameters."
    },
    {
      "id": "budget-confound",
      "prompt": "A three-agent system wins while using three times as many model calls. Does that establish the benefit of multi-agent collaboration?",
      "options": [
        "No: control computational budget and task decomposition.",
        "Yes: a higher score establishes the cause."
      ],
      "answer": 0,
      "explanation": "No. We must control for computational budget and task decomposition."
    },
    {
      "id": "upstream-error",
      "prompt": "The Writer misreads a scene, and the other agents create a coherent storyboard based on that reading. What happened?",
      "options": [
        "Agreement validated the original interpretation.",
        "Independent training changed the model weights.",
        "An upstream interpretation error propagated through the workflow."
      ],
      "answer": 2,
      "explanation": "An upstream interpretation error propagated through the workflow. The system may be internally consistent while still being wrong."
    }
  ]
,
  sections: [...lesson13Sections, ...oneAdSections]
};
